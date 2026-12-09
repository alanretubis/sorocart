# Shopper Order History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "My orders" page where a signed-in shopper tracks their orders in a store and reaches any unpaid one to pay it.

**Architecture:** A list function in `src/lib/shopper/orderHistory.ts` (settles arrived payments first, then reads the account's orders in that store) behind `GET /api/shopper/orders`; a pure `orderLabel` maps order + payment status to the spec's label and filter. The page `/store/{publicKey}/orders` renders it in the store theme through `ShopperPage`; the header's shopper group links to it.

**Tech Stack:** Next.js 14 App Router, Prisma, Tailwind/Shadcn, Jest, Playwright.

**Spec:** `docs/superpowers/archive/specs/2026-11-18-shopper-order-history-design.md`

## Global Constraints

- Branch `feature/shopper-order-history` from `origin/develop` (after #57 merges). Conventional commits ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; `npm run test:ui` runs on every commit (approved builds).
- Only the signed-in shopper's own orders, in this store. No database change.
- Labels exactly: `To pay`, `Payment arranged by store`, `Paid, being prepared`, `Fulfilled`, `Cancelled`, `Cancelled — refund due`; extra note `Paid twice — contact the store`.
- Filters exactly: `All`, `To pay`, `In progress`, `Completed`, `Cancelled`, each with `(n)`.
- Copy: `My orders` (heading and header link), `Pay now`, `View order`, `You haven't placed any orders here yet.`, `Sign in to see your orders.`, `Showing your newest 100 orders.`, empty filter `No orders here.`
- At most 100 orders, newest first. `private, no-store`; network-only in the service worker.
- `orders` joins `RESERVED_SLUGS` in `src/lib/storeContent.ts`.

## Review Focus

1. A shopper of another store, or a signed-out caller, gets 401 and no orders; another shopper's orders never appear. → Task 1 route test.
2. A payment that arrived since the last look shows the order as paid on the list (settle runs first), and a settle failure still returns the list. → Task 1 test.
3. Payable is decided like the order page: an order with no memo, a non-payable asset, or USDC without a configured issuer is "Payment arranged by store", never "To pay". → Task 1 `orderLabel`/payable tests.
4. Long product names and many items never overflow at phone width; the summary shows two lines then "and N more". → Task 2 unit test and Task 3 browser test.
5. The list is never served from the service-worker cache (page and API). → Task 3 browser test.

---

### Task 1: The list and the API

**Files:**
- Create: `src/lib/shopper/orderHistory.ts`, `src/app/api/shopper/orders/route.ts`
- Modify: `src/lib/storeContent.ts` (`RESERVED_SLUGS`), `next.config.js` (add `/store/:publicKey/orders` to the `no-store` list; extend the network-only regex `(?:preview|cart|checkout|order)` with `orders`)
- Test: `src/lib/shopper/__tests__/orderHistory.test.ts`, `src/app/api/shopper/__tests__/orders-list-route.test.ts`, the reserved-slug case in `src/lib/__tests__/storeContent.test.ts`

**Interfaces:**
- Produces:
  - `type OrderFilter = 'TO_PAY' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'`
  - `orderLabel(o: { status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; paymentStatus: 'UNPAID' | 'PAID'; payable: boolean }): { label: string; filter: OrderFilter; canPay: boolean }` (per the spec table; `canPay` only for `To pay`)
  - `interface OrderSummary { number: number; createdAt: string; status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; paymentStatus: 'UNPAID' | 'PAID'; payable: boolean; assetCode: string; total: string; items: { name: string; quantity: number }[]; paidTwice: boolean }`
  - `MAX_SHOPPER_ORDERS = 100`
  - `listShopperOrders(accountId: string, storeId: string): Promise<{ orders: OrderSummary[]; truncated: boolean }>`
  - `GET /api/shopper/orders?store={publicKey}` → `{ orders, truncated }`; 401 `{ error: 'Sign in to see your orders.' }` when there is no session or it is for another store.

- [ ] **Step 1: Write the failing tests**
  `orderLabel`: one case per spec table row, e.g.
  ```ts
  expect(orderLabel({ status: 'PENDING', paymentStatus: 'UNPAID', payable: true })).toEqual({ label: 'To pay', filter: 'TO_PAY', canPay: true });
  expect(orderLabel({ status: 'PENDING', paymentStatus: 'UNPAID', payable: false })).toEqual({ label: 'Payment arranged by store', filter: 'IN_PROGRESS', canPay: false });
  expect(orderLabel({ status: 'PENDING', paymentStatus: 'PAID', payable: true })).toEqual({ label: 'Paid, being prepared', filter: 'IN_PROGRESS', canPay: false });
  expect(orderLabel({ status: 'FULFILLED', paymentStatus: 'UNPAID', payable: true }).filter).toBe('COMPLETED');
  expect(orderLabel({ status: 'CANCELLED', paymentStatus: 'PAID', payable: true }).label).toBe('Cancelled — refund due');
  expect(orderLabel({ status: 'CANCELLED', paymentStatus: 'UNPAID', payable: true })).toEqual({ label: 'Cancelled', filter: 'CANCELLED', canPay: false });
  ```
  `listShopperOrders` (prisma mocked like `ownerOrders.test.ts`): calls `settleStoreOrders(storeId)` before reading; queries `where: { storeId, accountId }`, newest first (`[{ createdAt: 'desc' }, { number: 'desc' }]`), `take: 101`; maps totals with `formatMoney`, items to `{ name, quantity }`, `paidTwice` from `extraTxHashes.length > 0`; `payable` false for no memo, an asset `payableAsset` rejects, or USDC without `usdcIssuer()`; returns `truncated: true` and 100 orders when 101 rows come back; a settle that throws still returns the list. Review Focus 2 and 3.
  Route (fake shopper DB like `checkout-routes.test.ts`): signed in → 200 with only that account's orders and `Cache-Control: private, no-store`; signed out → 401 with the copy; a session for another store → 401; another shopper's orders are absent. Review Focus 1.
  storeContent: a new page cannot take the slug `orders`, and a stored page with slug `orders` fails validation (same assertions as the existing `cart` case).

- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/shopper/__tests__/orderHistory.test.ts src/app/api/shopper/__tests__/orders-list-route.test.ts src/lib/__tests__/storeContent.test.ts` — Expected: FAIL (module missing; `orders` not reserved).

- [ ] **Step 3: Implement** — `orderLabel` and `listShopperOrders` in `orderHistory.ts` (payable rule shared with `ownerOrders.ts`'s `isPayable`: extract it to `orderHistory.ts` or a small shared helper rather than copying); the route mirrors `orders/[number]/route.ts` (`publishedStoreId`, `getShopperSession`); config and reserved slug as listed.

- [ ] **Step 4: Run to pass** — `npx jest` and `npx tsc --noEmit` — Expected: all pass.

- [ ] **Step 5: Commit** — `git commit -m "feat: list a shopper's orders in a store"`

### Task 2: The My orders page and the header link

**Files:**
- Create: `src/components/storefront/OrderHistory.tsx`, `src/app/store/[publicKey]/orders/page.tsx`
- Modify: `src/components/storefront/ShopperSignIn.tsx`
- Test: `src/components/storefront/__tests__/OrderHistory.test.tsx`, `src/components/storefront/__tests__/ShopperSignIn.test.tsx`

**Interfaces:**
- Consumes: `GET /api/shopper/orders`, `OrderSummary`, `orderLabel`, `OrderFilter` (Task 1); `useShopper`, `ShopperPage`, `GoogleSignInButton`, `shopperCard`.
- Produces: `<OrderHistory publicKey={string} />`; `itemSummary(items: { name: string; quantity: number }[]): string` → `"2 × Mango jam, 1 × Bread"`, and with more than two lines `"… and 3 more"` (exported for the test).

- [ ] **Step 1: Write the failing tests** (`useShopper` mocked, `fetch` mocked)
  - Signed in with four orders (to pay, paid, fulfilled, cancelled-paid): heading `My orders`; one `<li>` per order, newest first, each with `Order #n`, the date, the summary, `total assetCode` and its label; the to-pay order has a `Pay now` link to `/store/GABC/order/12`, the others `View order` links.
  - Filters: a `group` named `Filter orders` with `All (4)`, `To pay (1)`, `In progress (1)`, `Completed (1)`, `Cancelled (1)` buttons (`aria-pressed`); pressing `To pay` shows only order 12; a filter with none shows `No orders here.`
  - `paidTwice` shows `Paid twice — contact the store`.
  - `truncated: true` shows `Showing your newest 100 orders.`
  - No orders: `You haven't placed any orders here yet.` and a link back to `/store/GABC`.
  - Signed out: `Sign in to see your orders.` and the Google button; no request is made.
  - A failed load: an alert `Couldn't load your orders.` with `Try again` that reloads.
  - `itemSummary`: two items as above; four items → `"2 × A, 1 × B and 2 more"`. Review Focus 4.
  - `ShopperSignIn`: signed in shows a `My orders` link to `/store/GABC/orders`; signed out does not.

- [ ] **Step 2: Run to see them fail** — `npx jest src/components/storefront/__tests__/OrderHistory.test.tsx src/components/storefront/__tests__/ShopperSignIn.test.tsx` — Expected: FAIL.

- [ ] **Step 3: Implement** — list as cards like the order page's sub-cards (`rounded-lg border bg-slate-50`), status as a pill, `Pay now` styled as the primary button and `View order` as a text link; summary with `break-words`; dates with `toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })`. The header link sits before Cart, same outline style.

- [ ] **Step 4: Run to pass** — `npx jest` — Expected: pass.

- [ ] **Step 5: Commit** — `git commit -m "feat: My orders page for shoppers, linked from the store header"`

### Task 3: Browser tests and docs

**Files:**
- Create: `tests/e2e/shopper-order-history.spec.ts`
- Modify: `tests/e2e/shopper-caching.spec.ts`, `docs/shopper-cart-and-orders.md`, `docs/git-strategy.md`, the spec's status line
- Test: the files above

**Interfaces:**
- Consumes: Tasks 1–2; `placeShopperOrderKeepingSession`, `publishShop`, `fakeHorizon.addPayment`, `api.request.patch('/api/store/orders/{n}', …)`.

- [ ] **Step 1: Write the browser tests**
  - One shopper places four orders (same session); the owner fulfils one and cancels one; one is paid through `fakeHorizon.addPayment` with its memo (Review Focus 2: it shows `Paid, being prepared` on first load of the list). The list shows each label; `To pay (1)` filters to the unpaid one; `Pay now` opens the order page with the `Pay with Stellar` card.
  - `My orders` in the header goes to the page from the store front.
  - Another shopper of the same store sees only their own orders; a signed-out visitor sees `Sign in to see your orders.`.
  - An order with a 120-character product name and five items: no horizontal overflow at phone width, summary ends `and 3 more` (Review Focus 4).
  - axe in light and dark on the list.
  - `shopper-caching.spec.ts`: add `/store/{key}/orders` and `/api/shopper/orders?store=…` to the never-cached checks (Review Focus 5).

- [ ] **Step 2: Run them** — `npx playwright test tests/e2e/shopper-order-history.spec.ts tests/e2e/shopper-caching.spec.ts` — Expected: pass (they exercise Tasks 1–2).

- [ ] **Step 3: Docs** — `docs/shopper-cart-and-orders.md`: "What shoppers can do" (My orders), "Orders and privacy" (the list route, 401 rules, never cached), reserved slugs now include `orders`; `docs/git-strategy.md` Phase 8 line; spec status `built`.

- [ ] **Step 4: Commit** — `git commit -m "test: browser tests and docs for My orders"`
