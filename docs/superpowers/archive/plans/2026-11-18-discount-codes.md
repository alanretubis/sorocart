# Discount Codes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store owners create discount codes on `/discounts`; a signed-in shopper applies one at checkout and the order is placed and paid at the discounted total.

**Architecture:** Pure rules in `src/lib/discounts/rules.ts` (parse the owner's form, normalize a code, compute a discount or the reason it does not apply). `src/lib/discounts/store.ts` reads and writes `DiscountCode` rows for the owner API. `placeOrder` takes an optional code, takes a use under a row lock inside its existing transaction and stores `subtotal`, `discountAmount` and the discounted `total`, so payment, settle-on-read and the QR code work unchanged. Cancelling an order gives the use back.

**Tech Stack:** Next.js 14 App Router, Prisma (Postgres), Prisma.Decimal money, Tailwind/Shadcn, Jest, Playwright.

**Spec:** `docs/superpowers/archive/specs/2026-11-18-discount-codes-design.md`

## Global Constraints

- Branch `feature/discount-codes` from `origin/develop`. Conventional commits ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `npm run test:ui` runs on every commit through the hook (a build: needs the owner's approval for this branch).
- Schema change is additive only. Apply it with `scripts/test-db.sh` for `sorocart_test`; the development database (`sorocart-local-db-1`) gets it from the app container's `prisma db push --skip-generate` on start, after an approved `docker compose -p sorocart up -d --build -V --no-deps app`. Never `down -v`.
- Money is `Prisma.Decimal` with 7 places (`src/lib/money.ts`); never floats after `toMoney`.
- Code text: `/^[A-Z0-9-]{4,32}$/` after `trim().toUpperCase()`. Percent: integer 1–99. Fixed amount: > 0, ≤ 7 decimal places. Discount rounded with `ROUND_DOWN` to 7 places.
- A code with an `assetCode` (every FIXED code, and any code with `minTotal`) applies only to carts in that asset.
- The discount must leave a total > 0, otherwise the code does not apply.
- Shopper messages exactly: `Enter a discount code.`, `That code isn't valid.`, `That code has expired.`, `That code has been used up.`, `You've already used that code.`, `That code needs an order of at least {min} {asset}.`, `That code is for orders in {asset}.`, `That code can't be used on this order.`
- Shopper copy: field label `Discount code`, buttons `Apply` and `Remove`, lines `Subtotal`, `Discount ({CODE})` with a `−` minus sign before the amount, `Total`.
- Owner copy: page heading `Discounts`, toolbar link `Discounts`, list status `Active`/`Inactive`, buttons `Create code`, `Deactivate`, `Reactivate`, usage `Used {n}` or `Used {n} of {m}`.
- Uses count orders that are not cancelled. Cancelling gives the use back.
- All new routes `private, no-store`; owner writes call `requireStoreOwner` and `requireOrigin`; shopper routes follow the checkout route (`publishedStoreId`, `getShopperSession`, 401 for another store).

## Review Focus

1. Two shoppers apply the last use of a capped code at the same moment: exactly one order gets it, the other gets 409 `That code has been used up.` and no order. → Task 3 browser race test against Postgres.
2. One shopper places two orders with a once-per-shopper code in parallel (two tabs): only one is discounted. → Task 3 unit test that the per-shopper count runs after the row update, and the Task 5 browser test.
3. The cart changes between Apply and Place order (an item removed so the minimum is no longer met, or a price change): the order is not placed at a stale discount. → Task 3 test that `placeOrder` re-checks against the re-priced cart.
4. A browser sends its own `discountAmount`, `subtotal` or `total`, or a code for another store: ignored or rejected; only the server's computation is stored. → Task 3 route test.
5. A cancelled discounted order: the use comes back once, even if cancel is pressed twice. → Task 3 test on `changeOrderStatus`.

---

### Task 1: Schema and discount rules

**Files:**
- Modify: `prisma/schema.prisma` (new `DiscountCode`, `DiscountKind`; `Order` fields; `Store.discountCodes` relation)
- Create: `src/lib/discounts/rules.ts`
- Test: `src/lib/discounts/__tests__/rules.test.ts`

**Interfaces:**
- Produces:
  - Prisma: `enum DiscountKind { PERCENT FIXED }`; `model DiscountCode { id String @id @default(cuid()); storeId String; store Store @relation(...); code String; kind DiscountKind; percent Int?; amount Decimal? @db.Decimal(20,7); assetCode String?; minTotal Decimal? @db.Decimal(20,7); expiresAt DateTime?; maxUses Int?; usedCount Int @default(0); oncePerShopper Boolean @default(false); active Boolean @default(true); createdAt DateTime @default(now()); orders Order[]; @@unique([storeId, code]) }`. `Order` adds `subtotal Decimal? @db.Decimal(20,7)`, `discountCodeId String?` (relation `onDelete: SetNull`), `discountCode String?`, `discountAmount Decimal? @db.Decimal(20,7)`, and `@@index([discountCodeId, accountId])`.
  - `normalizeCode(input: unknown): string | null` (trimmed upper-case text matching the code pattern, else null)
  - `interface DiscountTerms { code: string; kind: 'PERCENT' | 'FIXED'; percent: number | null; amount: Prisma.Decimal | null; assetCode: string | null; minTotal: Prisma.Decimal | null; expiresAt: Date | null; maxUses: number | null; oncePerShopper: boolean }`
  - `parseDiscountInput(input: unknown): DiscountTerms` — throws `ApiError(400, message)` with: `Enter a code of 4 to 32 letters, numbers or dashes.`, `Enter a percent from 1 to 99.`, `Enter an amount above 0.`, `Choose the currency for this code.`, `Enter a minimum above 0.`, `Choose an expiry date in the future.`, `Enter a uses limit of 1 or more.`
  - `type DiscountRefusal = { code: 'invalid' | 'expired' | 'used-up' | 'already-used' | 'below-minimum' | 'other-asset' | 'too-large'; message: string }`
  - `applyDiscount(terms: DiscountTerms & { active: boolean; usedCount: number }, cart: { subtotal: Prisma.Decimal; assetCode: string }, now: Date, usedByShopper: boolean): { discount: Prisma.Decimal; total: Prisma.Decimal } | DiscountRefusal`

- [ ] **Step 1: Write the failing tests** — `normalizeCode`: `' summer10 '` → `'SUMMER10'`; `'abc'`, `'a'.repeat(33)`, `'NO SPACES'`, `'ÜBER10'`, `42` → `null`. `parseDiscountInput`: a valid percent code and a valid fixed code round-trip; each message above for its bad input (percent `0`, `100`, `12.5`; amount `0`, `'1.12345678'`; FIXED without asset; minimum without asset; expiry in the past; `maxUses: 0`); unknown fields are dropped. `applyDiscount`, one test per refusal in the order of the spec's table (inactive → invalid; expired at `expiresAt` exactly; `usedCount >= maxUses` → used-up; `usedByShopper && oncePerShopper` → already-used; `subtotal < minTotal` → `That code needs an order of at least 20.00 XLM.`; other asset → `That code is for orders in USDC.`; a fixed `36.50` on a `36.50` subtotal → too-large); and the amounts: 10% of `36.50` → discount `3.65`, total `32.85`; 33% of `10` → `3.3` exactly; 33% of `0.0000002` rounds down to `0` → too-large (a zero discount does not apply); fixed `5` XLM on `36.50` XLM → total `31.50`.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/discounts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the schema changes and `rules.ts`. Check order in `applyDiscount` is the table's order, so the first failing rule is the one reported. Run `npx prisma generate` (no database change).
- [ ] **Step 4: Run to pass** — `npx jest src/lib/discounts && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: discount code schema and rules`

### Task 2: Owner codes — API and /discounts page

**Files:**
- Create: `src/lib/discounts/store.ts`, `src/app/api/store/discounts/route.ts`, `src/app/api/store/discounts/[id]/route.ts`, `src/app/discounts/page.tsx`, `src/components/builder/DiscountsPanel.tsx`
- Modify: `src/app/page.tsx` (toolbar link after Orders), `next.config.js` (`/api/store/discounts`, `/api/store/discounts/:path*`, `/discounts` in the `no-store` list and the service-worker network-only rule)
- Test: `src/lib/discounts/__tests__/store.test.ts`, `src/app/api/store/__tests__/discounts-routes.test.ts`, `src/components/builder/__tests__/DiscountsPanel.test.tsx`, the toolbar case in `src/app/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: `parseDiscountInput`, `DiscountTerms` (Task 1); `requireStoreOwner`, `requireOrigin`, `apiRoute`, `readJson`.
- Produces:
  - `interface DiscountView { id: string; code: string; kind: 'PERCENT' | 'FIXED'; percent: number | null; amount: string | null; assetCode: string | null; minTotal: string | null; expiresAt: string | null; maxUses: number | null; usedCount: number; oncePerShopper: boolean; active: boolean; createdAt: string }`
  - `listDiscounts(publicKey: string): Promise<DiscountView[]>` (newest first), `createDiscount(publicKey: string, terms: DiscountTerms): Promise<DiscountView>` (409 `A code with that name already exists.` on the unique constraint), `setDiscountActive(publicKey: string, id: string, active: boolean): Promise<DiscountView>` (404 for another store's id)
  - `GET /api/store/discounts` → `{ discounts }`; `POST` → 201 `{ discount }`; `PATCH /api/store/discounts/{id}` with `{ active: boolean }` → `{ discount }`
  - `<DiscountsPanel />` (fetches the list, renders the form and the list)

- [ ] **Step 1: Write the failing tests** — store: create/list/activate scoped by the owner's store, duplicate code → 409, another store's id → 404. Routes: no wallet session → 401; POST/PATCH without same origin → 403; POST with bad input → 400 with the Task 1 message; `Cache-Control: private, no-store`. Panel: heading `Discounts`; creating `SUMMER10` 10% shows it first in the list with `Active`, `Used 0`; a FIXED code needs the currency select; `Deactivate` sends `PATCH { active: false }` and shows `Inactive` with `Reactivate`; a capped code shows `Used 2 of 50`; a server error shows in an alert. Toolbar: a `Discounts` link to `/discounts` after `Orders`.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/discounts src/app/api/store/__tests__/discounts-routes.test.ts src/components/builder/__tests__/DiscountsPanel.test.tsx src/app/__tests__/page.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** — the page copies `src/app/products/page.tsx`'s owner gate and header; the panel uses the existing Shadcn `Input`, `Select`, `Switch` (once per shopper), `Button` and `Card`; the expiry is a date input sent as the end of that day in the browser's time zone (`new Date(y, m, d, 23, 59, 59, 999).toISOString()`).
- [ ] **Step 4: Run to pass** — the Step 2 command, then `npx jest && npx tsc --noEmit && npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: owners create and deactivate discount codes on a Discounts page`

### Task 3: Applying a code — check API, checkout and cancel

**Files:**
- Create: `src/lib/discounts/redeem.ts`, `src/app/api/shopper/discount/route.ts`
- Modify: `src/lib/shopper/checkout.ts` (`placeOrder`, `OrderView`, `getOrderView`), `src/app/api/shopper/checkout/route.ts`, `src/lib/ownerOrders.ts` (cancel gives the use back; `OwnerOrderView` gains the discount), `src/lib/shopper/__tests__/fakeShopperDb.ts` (discount rows)
- Test: `src/lib/discounts/__tests__/redeem.test.ts`, `src/lib/shopper/__tests__/checkout.test.ts`, `src/app/api/shopper/__tests__/discount-route.test.ts`, `src/app/api/shopper/__tests__/checkout-routes.test.ts`, `src/lib/__tests__/ownerOrders.test.ts`, `tests/e2e/discount-codes.spec.ts` (the race only)

**Interfaces:**
- Consumes: `normalizeCode`, `applyDiscount`, `DiscountRefusal` (Task 1); `priceCart`.
- Produces:
  - `class DiscountConflict extends ApiError` (status 409, carries `refusal: DiscountRefusal`)
  - `checkDiscount(accountId: string, storeId: string, input: unknown): Promise<{ code: string; subtotal: string; discount: string; total: string; assetCode: string }>` — prices the account's cart as checkout does; throws `ApiError(400, …)` with the spec's message for every refusal, `Enter a discount code.` for empty input.
  - `redeemInTransaction(tx: Prisma.TransactionClient, args: { storeId: string; accountId: string; code: string; subtotal: Prisma.Decimal; assetCode: string; now: Date }): Promise<{ discountCodeId: string; code: string; discount: Prisma.Decimal; total: Prisma.Decimal }>` — throws `DiscountConflict`.
  - `placeOrder(accountId, storeId, contact, location = null, discountCode: string | null = null)`; checkout body field `discountCode` (string, at most 32 characters; anything else in the body still ignored); a `DiscountConflict` answers 409 `{ error, discount: refusal.code }`.
  - `POST /api/shopper/discount` `{ store, code }` → 200 `{ code, subtotal, discount, total, assetCode }`, 400 `{ error }`, 401 signed out or another store.
  - `OrderView` and `OwnerOrderView` gain `subtotal: string` (equals `total` for an order without a discount) and `discount: { code: string; amount: string } | null`.

- [ ] **Step 1: Write the failing tests**
  - `redeemInTransaction` (fake tx): the `usedCount` update runs **before** the per-shopper order count (record the call order; Review Focus 2); the update's `where` requires `active: true`, an unexpired or null `expiresAt`, and `usedCount < maxUses` when capped; an update that matches 0 rows re-reads the code to report `invalid`, `expired` or `used-up`; a once-per-shopper code with an existing non-cancelled order by the account → `already-used`; a cancelled earlier order does not count.
  - `placeOrder` with a code: stores `subtotal`, `discountCodeId`, `discountCode`, `discountAmount` and `total = subtotal − discount`; the memo is drawn as before; a refusal rolls back (stock and cart unchanged, no order). Cart re-priced so the minimum fails → `DiscountConflict` `below-minimum` (Review Focus 3). Without a code nothing changes (existing tests pass untouched).
  - Checkout route: `discountCode: 'summer10'` is normalized; `discountAmount`, `subtotal`, `total` in the body are ignored (Review Focus 4); a code from another store → 409 `That code isn't valid.`
  - Discount route: each table row's message; signed out → 401; the response never includes the code's caps or usage counts.
  - `changeOrderStatus(…, 'cancel')` on a discounted order decrements `usedCount` once; a second cancel is the existing 409 and leaves it (Review Focus 5). `listOwnerOrders` shows `subtotal` and `discount`.
  - Browser race (`discount-codes.spec.ts`): a code with `maxUses: 1`; two shoppers with carts check out at the same time with it → statuses `[201, 409]`, the 409 says `That code has been used up.`, and `usedCount` is 1 (Review Focus 1). Follow the last-unit race in `shopper-checkout.spec.ts`.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/discounts src/lib/shopper src/app/api/shopper src/lib/__tests__/ownerOrders.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** — in `placeOrderOnce`, after pricing and taking stock, call `redeemInTransaction` when a code was sent; `DiscountConflict` is not retried by the memo-collision loop.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit`, then `bash scripts/test-db.sh && npx playwright test tests/e2e/discount-codes.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: apply a discount code at checkout, one use at a time`

### Task 4: The code at checkout, on the order page and in the owner's Orders

**Files:**
- Modify: `src/components/storefront/CheckoutForm.tsx`, `src/components/storefront/OrderConfirmation.tsx`, `src/components/builder/OrdersPanel.tsx`
- Create: `src/components/storefront/DiscountField.tsx`
- Test: `src/components/storefront/__tests__/DiscountField.test.tsx`, `src/components/storefront/__tests__/CheckoutForm.test.tsx`, `src/components/storefront/__tests__/OrderConfirmation.test.tsx`, `src/components/builder/__tests__/OrdersPanel.test.tsx`

**Interfaces:**
- Consumes: `POST /api/shopper/discount`, checkout `discountCode` and its 409 `{ error, discount }`, `OrderView`/`OwnerOrderView` `subtotal` and `discount` (Task 3).
- Produces: `<DiscountField publicKey={string} applied={Applied | null} onChange={(a: Applied | null) => void} />` with `type Applied = { code: string; subtotal: string; discount: string; total: string; assetCode: string }`.

- [ ] **Step 1: Write the failing tests**
  - `DiscountField`: label `Discount code`; Apply with an empty field shows `Enter a discount code.` without a request; Apply posts `{ store, code }`; success shows `Discount (SUMMER10)` `−3.65 XLM` and a `Remove` button and calls `onChange`; a 400 shows its message in an alert linked to the field (`aria-describedby`) and keeps the text; Remove clears and calls `onChange(null)`; while applying, the button is busy and disabled.
  - `CheckoutForm`: with a code applied the summary reads `Subtotal 36.50 XLM`, `Discount (SUMMER10) −3.65 XLM`, `Total: 32.85 XLM`, and Place order sends `discountCode: 'SUMMER10'`; a 409 with `discount` removes the code, shows the message in the form's alert and the full total, and keeps the contact fields; a cart change (the cart total differs from the applied `subtotal`) drops the applied code and says `Your cart changed. Apply your code again.`
  - `OrderConfirmation` and `OrdersPanel`: a discounted order shows `Subtotal`, `Discount (SUMMER10) −3.65 XLM` and `Total: 32.85 XLM`; an order without one shows only `Total`, as now.
- [ ] **Step 2: Run to see them fail** — `npx jest src/components/storefront src/components/builder/__tests__/OrdersPanel.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** — the field sits in the `Your order` aside between the lines and the total; amounts use `break-words` so long asset codes wrap at phone width.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit && npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: discount code field at checkout, and the discount on order pages`

### Task 5: Browser tests and docs

**Files:**
- Modify: `tests/e2e/discount-codes.spec.ts` (from Task 3), `tests/e2e/shopper-caching.spec.ts`, `docs/shopper-cart-and-orders.md`, `docs/owner-orders.md`, `docs/stellar-payment.md` (the amount is the discounted total), `docs/git-strategy.md` (Phase 8 line), the spec's status line
- Test: the files above

**Interfaces:**
- Consumes: Tasks 1–4; `publishShop`, `placeShopperOrderKeepingSession`, `fakeHorizon.addPayment`, `api.request`.

- [ ] **Step 1: Write the browser tests**
  - The owner creates `SUMMER10` (10%) on `/discounts` and sees it listed; a shopper applies it at checkout, sees `Total: 32.85 XLM` (Mug 36.50), places the order; the order page and the owner's Orders show the discount; the payment card asks for `32.85`, and a `fakeHorizon` payment of `32.85` with the memo marks it paid.
  - A once-per-shopper code: the same shopper's second order gets `You've already used that code.`; after the owner cancels the first order it applies again.
  - Expired, deactivated, other-asset and below-minimum codes show their messages; Remove restores the full total.
  - Another wallet cannot list or change this store's codes (401/404).
  - axe in light and dark on `/discounts` and on checkout with a code applied; no horizontal overflow at phone width.
  - `shopper-caching.spec.ts`: `/api/shopper/discount` is never cached.
- [ ] **Step 2: Run them** — `npx playwright test tests/e2e/discount-codes.spec.ts tests/e2e/shopper-caching.spec.ts` — Expected: PASS.
- [ ] **Step 3: Docs** — what shoppers and owners can do, the rules from the spec, the schema change and how to apply it (`scripts/test-db.sh`; `docker compose -p sorocart up -d --build -V --no-deps app` for the local app), Phase 8 line, spec status `built`.
- [ ] **Step 4: Commit** — `test: browser tests and docs for discount codes`
