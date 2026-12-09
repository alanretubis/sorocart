# Owner Orders List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A store owner sees the orders shoppers placed, in a simple list in the builder, and can mark a pending order fulfilled or cancel it (cancelling returns its stock).

**Architecture:** Two owner-only API routes (list, change status) built on the existing wallet-session ownership check, one library module holding the list and the status transition, a `useOrders` hook, an `/orders` page modelled on the Products page, and an "Orders (n)" link in the builder toolbar. No new tables: slice 2 already created `Order` and `OrderItem`.

**Tech Stack:** Next.js 14 route handlers, Prisma, React, shadcn `AlertDialog`/`Button`/`Card`, Jest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md` (sections "Owner Orders", "Privacy and caching", "Testing"). Builds on `docs/shopper-cart-and-orders.md`. Branch: `feature/owner-orders`, off `origin/develop`.

## Global Constraints

- Owner-only: every orders route calls `requireStoreOwner(request)`; an order of another store is a 404, never a 403, so existence is not revealed. The signed-in shopper cookie never grants access.
- Allowed changes: `PENDING → FULFILLED` and `PENDING → CANCELLED` only. A fulfilled or cancelled order cannot be changed back (builder may not relax this).
- Cancelling returns stock in the same transaction as the status change, exactly once, even if two cancels race: the status change is a conditional update (`where status = PENDING`), and stock is returned only when it changed one row. An order item whose product was since deleted returns nothing.
- Shopper contact details (name, email, phone, address) are shown as plain text and returned only by the owner routes and the placing shopper's own confirmation; never logged or put in URLs.
- All routes use `apiRoute` (`Cache-Control: private, no-store`); PATCH calls `requireOrigin`; bodies bounded with `readJson(request, 1024)`. `/api/store/orders` is network-only in the service worker and `no-store` in `next.config.js`.
- List size: newest first, at most 200 orders returned.
- Amounts stay strings formatted by `formatMoney`.
- No new dependencies. Builds, schema pushes, merges and pushes need the owner's specific authorization. A change to what a user sees adds a browser test; `npm run test:ui` passes before each commit (never bypass the hook).

## Review Focus

- Two cancels (or a cancel and a fulfil) sent at once for the same order: exactly one wins, the other gets a 409, and stock is returned once.
- Cancelling an order whose product was deleted: the order is cancelled, nothing errors, other lines' stock is returned.
- Another owner lists, fulfils or cancels this store's orders by number: empty list or 404, and nothing changes.
- A shopper (signed in, no wallet session) calls the owner routes: 401.
- A body with an unknown action, a missing action, or extra fields such as `status` or `total`: 400 or ignored, never applied.
- An order number that is zero, negative, huge, fractional or non-numeric: 404.
- A store with no orders, and one with more than 200: the page shows an empty message / the newest 200 and says so.
- Contact details with markup or very long lines render as text and do not break the layout at phone width.
- The shopper's confirmation page shows the new status after the owner changes it.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/ownerOrders.ts` (create) | `OwnerOrderView`, `listOwnerOrders`, `changeOrderStatus` |
| `src/app/api/store/orders/route.ts` (create) | owner list |
| `src/app/api/store/orders/[number]/route.ts` (create) | owner status change |
| `src/hooks/useOrders.ts` (create) | client state and actions |
| `src/components/builder/OrdersPanel.tsx` (create) | list, filter, actions |
| `src/app/orders/page.tsx` (create) | owner page |
| `src/app/page.tsx` (modify) | "Orders (n)" toolbar link |
| `next.config.js` (modify) | no-store header and network-only rule |
| `tests/e2e/helpers/shopper.ts` (modify) | `placeShopperOrder` |
| `tests/e2e/owner-orders.spec.ts` (create) | browser and API tests |
| `docs/owner-orders.md` (create) | notes |

---

### Task 1: Owner order list and status change

**Files:**
- Create: `src/lib/ownerOrders.ts`
- Test: `src/lib/__tests__/ownerOrders.test.ts`

**Interfaces:**
- Consumes: `formatMoney` from `@/lib/money`; Prisma `order`, `orderItem`, `product`, `store`.
- Produces:
  - `OwnerOrderView = { number: number; status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; createdAt: string; assetCode: string; total: string; name: string; email: string; phone: string; address: string; items: { name: string; quantity: number; unitPrice: string; lineTotal: string }[] }`.
  - `listOwnerOrders(publicKey: string): Promise<{ orders: OwnerOrderView[]; pendingCount: number; truncated: boolean }>`: this owner's store's orders, newest first (`createdAt desc`, then `number desc`), at most 200; `pendingCount` counts all pending orders (not just the 200); `truncated` is true when more than 200 exist. A wallet with no store returns empty.
  - `changeOrderStatus(publicKey: string, number: number, action: 'fulfill' | 'cancel'): Promise<OwnerOrderView>`: one `prisma.$transaction`: find the order by `{ number, store: { user: { publicKey } } }` (`ApiError(404, 'Order not found')` otherwise); `order.updateMany({ where: { id, status: 'PENDING' }, data: { status } })`; `count !== 1` → `ApiError(409, 'Only pending orders can be changed.')`; for `cancel`, for each item with a `productId`, `product.updateMany({ where: { id: productId, storeId }, data: { inventory: { increment: quantity } } })`; return the updated view.

- [ ] **Step 1: Write failing tests** (mock `@/lib/db/prisma` with `jest.fn` per call, as in `src/app/api/store/__tests__/merchandising.test.ts`): `lists the owner's orders newest first with formatted amounts and plain contact details`, `counts all pending orders and flags truncation beyond 200`, `a wallet with no store gets an empty list`, `fulfil moves a pending order to FULFILLED and returns no stock`, `cancel moves it to CANCELLED and increments each item's product stock by its quantity`, `cancel skips an item whose product was deleted (productId null) and still cancels`, `a non-pending order is a 409 and nothing changes`, `when the conditional update changes no row (a rival won) the result is 409 and no stock is returned`, `an unknown number or another owner's order is a 404`, `a non-integer, zero or negative number is a 404`.
- [ ] **Step 2:** Run `npx jest src/lib/__tests__/ownerOrders`; expected FAIL.
- [ ] **Step 3:** Implement to the signatures above.
- [ ] **Step 4:** Re-run plus `npx tsc --noEmit`; expected PASS.

### Task 2: Owner API routes

**Files:**
- Create: `src/app/api/store/orders/route.ts`, `src/app/api/store/orders/[number]/route.ts`
- Test: `src/app/api/store/__tests__/orders.test.ts`

**Interfaces:**
- Consumes: Task 1; `requireStoreOwner`, `requireOrigin` (inside it for non-GET), `apiRoute`, `readJson`.
- Produces: `GET /api/store/orders` → `{ orders, pendingCount, truncated }`; `PATCH /api/store/orders/{number}` body `{ action: 'fulfill' | 'cancel' }` → `{ order }`. Missing wallet session: 401; foreign Origin on PATCH: 403.

- [ ] **Step 1: Write failing tests** (session mocked as in `merchandising.test.ts`): `GET returns the list privately`, `GET without a wallet session is 401`, `a shopper-only cookie is not a wallet session (401)`, `PATCH fulfil and cancel return the updated order`, `PATCH rejects a missing or unknown action with 400 and changes nothing`, `extra body fields such as status and total are ignored`, `PATCH with a foreign Origin is 403`, `a bad number (abc, 0, -1, 1.5, 99999999999) is 404`, `a 409 from the library is returned as 409`.
- [ ] **Step 2:** Run `npx jest src/app/api/store/__tests__/orders`; expected FAIL.
- [ ] **Step 3:** Implement (`export const dynamic = 'force-dynamic'`).
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 3: Client hook

**Files:**
- Create: `src/hooks/useOrders.ts`
- Test: `src/hooks/__tests__/useOrders.test.tsx`

**Interfaces:**
- Produces: `useOrders(publicKey: string | null): { orders: OwnerOrderView[]; pendingCount: number; truncated: boolean; isLoading: boolean; error: string | null; fulfill: (number: number) => Promise<void>; cancel: (number: number) => Promise<void> }`. Loads `GET /api/store/orders` when `publicKey` is set (clears when it changes or is null); `fulfill`/`cancel` PATCH and replace that order in the list, adjust `pendingCount`, and reject with the server message on failure (same shape as `useProducts`); a 401 dispatches the existing `sorocart-session-expired` event like `useProducts` does.

- [ ] **Step 1: Write failing tests:** `loads orders for the wallet and clears them when the wallet changes`, `fulfil patches and updates the order and the pending count`, `cancel does the same`, `a rejected change keeps the list and rejects with the server message`, `a 401 raises the session-expired event`, `a change that finishes after the wallet changed does not touch the new wallet's list` (mirror the equivalent `useProducts` test).
- [ ] **Step 2:** Run `npx jest src/hooks/__tests__/useOrders`; expected FAIL.
- [ ] **Step 3:** Implement following `src/hooks/useProducts.ts`.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 4: Orders panel and page

**Files:**
- Create: `src/components/builder/OrdersPanel.tsx`, `src/app/orders/page.tsx`
- Test: `src/components/builder/__tests__/OrdersPanel.test.tsx`, `src/app/orders/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: Task 3 `useOrders` result type.
- Produces: `OrdersPanel({ orders, isLoading, truncated, onFulfill, onCancel })`: a status filter (`All`, `Pending`, `Fulfilled`, `Cancelled`, with counts) and, newest first, one card per order: "Order #N", date (`toLocaleString`), status as a text badge (colour never the only cue), items, total with asset, then name, email, phone and address as plain text (`whitespace-pre-line break-words`). Pending orders have **Mark fulfilled** (`aria-label` `Mark order #N fulfilled`) and **Cancel order** (`aria-label` `Cancel order #N`); Cancel opens an `AlertDialog` ("Cancel order #N?" / "The items go back into stock." / `Cancel order` confirm). Success shows a `sonner` toast ("Order #N fulfilled" / "Order #N cancelled"); failure shows the message in a `role="alert"`. Empty: "No orders yet." Loading: `role="status"`. When `truncated`, a note "Showing the newest 200 orders."
- `src/app/orders/page.tsx`: owner-only page structured like `src/app/products/page.tsx` (SiteHeader, signed-out message "Connect your wallet to see your orders.", "Back to builder" link, `<h1>Orders</h1>`).

- [ ] **Step 1: Write failing tests:** panel: `lists orders newest first with items, total and contact details as text`, `markup in contact details renders literally`, `the filter narrows the list and shows counts`, `only pending orders have actions`, `Mark fulfilled calls onFulfill and shows a toast`, `Cancel asks first, Cancel order confirms and calls onCancel, dismissing does nothing`, `a failed action shows an alert and keeps the order`, `empty, loading and truncated states`; page: `a connected owner sees the heading, the back link and loads orders for their wallet only`, `signed out shows the connect message and loads nothing`, `while hydrating shows nothing` (mirror `src/app/products/__tests__/page.test.tsx`, mocking `useOrders`).
- [ ] **Step 2:** Run `npx jest src/components/builder/__tests__/OrdersPanel src/app/orders`; expected FAIL.
- [ ] **Step 3:** Implement with existing shadcn components.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 5: Builder toolbar link

**Files:**
- Modify: `src/app/page.tsx` (next to the "Products (n)" link, add an "Orders (n)" link to `/orders` where n is `pendingCount`, shown once loaded; `title="Pending orders"`), `src/app/__tests__/page.test.tsx`, `src/app/__tests__/page.hydration.test.tsx` (mock `useOrders`)
- Test: same files

**Interfaces:** Consumes `useOrders` (called once, with the connected wallet or null, like `useProducts`).

- [ ] **Step 1: Write failing tests:** `the toolbar shows Orders (2) linking to /orders when two orders are pending`, `shows no count while loading and "Orders" alone for none pending`, `makes no orders request without a connected wallet`.
- [ ] **Step 2:** Run `npx jest src/app/__tests__`; expected FAIL.
- [ ] **Step 3:** Implement; keep the toolbar's existing layout tests passing (run `npx playwright test builder-layout --project=desktop` in Task 7 to confirm nothing overflows at phone width).
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 6: Caching rules

**Files:**
- Modify: `next.config.js` (add `/api/store/orders` and `/api/store/orders/:path*` to the `no-store` sources; add them to the `NetworkOnly` matcher's exact/prefix list)
- Test: extend `tests/e2e/wallet-ownership.spec.ts`'s private alias list, or add a case to `tests/e2e/owner-orders.spec.ts` (Task 7), following the pattern in `privateAliases`

- [ ] **Step 1:** Add a failing-first service-worker case: after the owner loads `/orders`, offline fetches of `/api/store/orders`, `/api/store/orders/`, `//api/store/orders` return no body and `caches` has no `/api/store/orders` entry.
- [ ] **Step 2:** Run it; expected FAIL, then update `next.config.js`; expected PASS.

### Task 7: Browser tests

**Files:**
- Modify: `tests/e2e/helpers/shopper.ts` (add `placeShopperOrder`)
- Create: `tests/e2e/owner-orders.spec.ts`

**Interfaces:**
- Produces `placeShopperOrder(browser: Browser, baseURL: string, use: ProjectUse, publicKey: string, productId: string, quantity: number, contact?: Partial<Contact>): Promise<number>`: in a fresh context, signs a new shopper in through the fake Google, adds the product through `/api/shopper/cart/items` with the app `Origin`, checks out through `/api/shopper/checkout`, closes the context and returns the order number.

- [ ] **Step 1: Write the specs** (desktop and mobile): `the owner sees orders placed by shoppers, newest first, with contact details`; `Mark fulfilled changes the status, survives a reload and removes the actions`; `Cancel asks first, then cancels and returns the stock to the product` (assert `productInventory` before and after); `dismissing the cancel dialog changes nothing`; `two cancels at once: one succeeds, one gets 409, stock is returned once` (API-level `Promise.all`); `cancelling an order whose product was deleted still works`; `another owner sees no orders and cannot fulfil or cancel this store's orders (404)`; `a shopper without a wallet session gets 401 from the owner routes`; `unknown actions and extra fields are rejected or ignored`; `the shopper's confirmation page shows the new status after the owner changes it`; `contact details with markup render as text and the list never overflows at phone width`; `the page has no axe violations in light and dark with a pending, a fulfilled and a cancelled order`; `the builder toolbar shows Orders (n) with the pending count`; `the signed-out page asks to connect a wallet`; plus the Task 6 service-worker case.
- [ ] **Step 2:** Run `npx playwright test owner-orders builder-layout --project=desktop` then both projects; expected: fails before Tasks 1–6, passes after.
- [ ] **Step 3:** Fix real defects in Tasks 1–6; never weaken assertions.

### Task 8: Docs and full gate

**Files:**
- Create: `docs/owner-orders.md`
- Modify: `docs/git-strategy.md` (mark `feature/owner-orders` built), `docs/testing.md` (new spec), `docs/shopper-cart-and-orders.md` (link; update "Owners cannot yet see or manage orders")

- [ ] **Step 1:** Write the doc: routes, allowed transitions, the exactly-once stock return, privacy, the Orders link and its pending count, limits (200 newest), and known gaps (no payment or "Paid" status yet, no email notifications, no search or date filters, no reopening an order).
- [ ] **Step 2:** With the dev app container stopped and Postgres running, run `npm run test:ui` (builds; needs the owner's approval for the commit). Expected: tsc, unit tests and all browser tests pass.
- [ ] **Step 3:** Ask the owner before any push, PR or merge.

---

## Self-review

- **Spec coverage:** owner Orders page with newest-first list, status, contact details, Mark fulfilled and Cancel (Tasks 1–5); cancel returns stock in the same transaction (1); statuses Pending/Fulfilled/Cancelled and no reopening (1); owner-only with 404 for foreign orders and 401 without a wallet session (1, 2); toolbar link (5); private caching (6); shopper confirmation reflects status (7). Payment and the "Paid" status stay in the payment phase.
- **Type consistency:** `OwnerOrderView` is defined once in Task 1 and consumed by name in Tasks 2–4; `useOrders`' return type feeds `OrdersPanel` props.
- **Proportion:** signatures, test names and values only; bodies are left to the implementer.
