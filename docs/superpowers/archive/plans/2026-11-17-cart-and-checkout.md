# Server Cart and Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shopper can add products to a server-side cart (as a guest or signed in), and a signed-in shopper can check out with name, email, phone and delivery address, creating a Pending order with stock subtracted safely. This is slice 2 of 3; the owner's Orders list is slice 3.

**Architecture:** A guest cart is keyed by an opaque cookie (hash stored); a signed-in shopper has one cart per account, and a guest cart merges into it when the shopper next reads or changes their cart. The server prices every cart from the current product rows and never trusts browser prices. Checkout runs in one database transaction that re-prices, subtracts stock with a conditional update, numbers the order per store, snapshots each line, and empties the cart. Amounts are exact decimals. No payment is taken: orders are created Pending.

**Tech Stack:** Next.js 14 route handlers, Prisma `Decimal` (Postgres), React context, Jest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md` (sections "Data model", "Cart and checkout", "Privacy and caching", "Testing"). Builds on the merged shopper sign-in (`docs/shopper-authentication.md`). Branch: `feature/cart-checkout`, off `origin/develop`.

## Global Constraints

- Amounts: order and line amounts are `Decimal(20,7)`; the server converts each product's float price once, rounding half up to 7 places, then sums in decimals, never floats. Amounts reach the browser as strings.
- Prices, totals and stock come from the server's product rows only; any price field in a request body is ignored.
- One asset per cart/order: a cart mixing `priceAssetCode` values cannot be checked out.
- Every `/api/shopper/*` response is `Cache-Control: private, no-store` (use `apiRoute`); POST/PATCH call `requireOrigin`; bodies bounded with `readJson(request, 4096)`.
- Shopper name, email, phone and address never appear in URLs, logs, error messages or published snapshots; they are returned only to the placing shopper (and, in slice 3, the store's owner).
- Limits: quantity 1–99 per line and never above current stock; at most 50 lines per cart; name 1–100 chars; email valid and ≤254; phone 7–20 chars of digits, spaces, `+`, `-`, `(`, `)`; address 5–500 chars.
- Cookie `sorocart-cart` (`__Host-` prefix on HTTPS): HttpOnly, SameSite Lax, 30 days, stores only a random token whose SHA-256 is in the database.
- Cart and order page addresses (`/store/{key}/cart`, `/checkout`, `/order/{number}`) are static routes that win over `[slug]`; the slugs `cart`, `checkout` and `order` join `RESERVED_SLUGS` so a new page can never hide them.
- No new dependencies. Builds, schema pushes to any database other than `sorocart_test`, merges and pushes need the owner's specific authorization. A change to what a user sees adds a browser test; `npm run test:ui` passes before each commit (never bypass the hook).

## Review Focus

- Two shoppers check out the last unit at once: exactly one order, the other gets a clear "no longer available" message, stock never goes negative.
- A request body that carries its own `price`, `total`, `unitPrice` or `status`: ignored; the order uses server prices and Pending.
- A product edited (price raised, stock lowered) or deleted between adding to cart and checkout: the cart view shows the change; checkout uses the new price only after the shopper sees it or fails with a clear message; a deleted product cannot be bought.
- Guest cart merges into the account cart on sign-in: quantities add and cap at stock; a second merge does nothing; another guest's cart is never touched.
- One shopper reads another's cart or order (by guessing an order number or store): not found; orders from one store never show on another.
- Quantity `0`, negative, fractional, huge, non-numeric, or a product id from another store: rejected without changing the cart.
- Checkout with an empty cart, a mixed-asset cart, a signed-out shopper, or invalid contact details: rejected, nothing created, stock unchanged.
- A product with `inventory` 0 or a cart line whose product is out of stock: no "Add to cart" button; the cart view flags the line.
- Contact details with markup or very long values render as plain text and are rejected beyond the limits.

---

## File Structure

| File | Responsibility |
|---|---|
| `prisma/schema.prisma` (modify) | `Cart`, `CartItem`, `Order`, `OrderItem`, `OrderStatus`; `Store.orderCounter` |
| `src/lib/money.ts` (create) | exact decimal helpers |
| `src/lib/shopper/cartPricing.ts` (create) | price a cart from product rows; issues |
| `src/lib/shopper/cart.ts` (create) | resolve/merge/add/set cart, cart view |
| `src/lib/shopper/checkout.ts` (create) | contact validation, `placeOrder`, order view |
| `src/lib/auth/session.ts` (modify) | cookie kind `'cart'` |
| `src/app/api/shopper/cart/route.ts`, `.../cart/items/route.ts`, `.../checkout/route.ts`, `.../orders/[number]/route.ts` (create) | HTTP edges |
| `src/hooks/useCart.tsx` (create) | `CartProvider` context and hook |
| `src/components/builder/ProductCard.tsx` (modify) | optional "Add to cart" when a provider exists |
| `src/components/storefront/ShopperSignIn.tsx` (modify) | add the cart link with a count |
| `src/components/storefront/StorefrontView.tsx` (modify) | wrap in `CartProvider` (not in preview); `custom` content prop |
| `src/components/storefront/ShopperPage.tsx`, `CartPanel.tsx`, `CheckoutForm.tsx`, `OrderConfirmation.tsx` (create) | store-framed pages |
| `src/app/store/[publicKey]/cart/page.tsx`, `checkout/page.tsx`, `order/[number]/page.tsx` (create) | routes |
| `src/lib/storeContent.ts` (modify) | reserve `cart`, `checkout`, `order` |
| `tests/e2e/shopper-cart.spec.ts`, `shopper-checkout.spec.ts` (create) | browser and API-level tests |
| `docs/shopper-cart-and-orders.md` (create) | notes |

---

### Task 1: Schema, reserved slugs, test cleanup

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/storeContent.ts`, `tests/e2e/helpers/db.ts`
- Test: `src/lib/__tests__/storeContent.test.ts`

**Interfaces:**
- Produces models: `Cart { id, storeId, accountId String? @unique, guestHash String? @unique, createdAt, updatedAt @updatedAt, items CartItem[] }`; `CartItem { id, cartId (onDelete Cascade), productId, quantity Int, @@unique([cartId, productId]) }`; enum `OrderStatus { PENDING FULFILLED CANCELLED }`; `Order { id, storeId, accountId, number Int, status OrderStatus @default(PENDING), assetCode String, total Decimal @db.Decimal(20,7), name, email, phone, address, createdAt, updatedAt, items OrderItem[], @@unique([storeId, number]) }`; `OrderItem { id, orderId (Cascade), productId String? (no relation, kept as a plain copy), name, unitPrice Decimal @db.Decimal(20,7), assetCode, quantity Int }`; `Store.orderCounter Int @default(0)`; relations from `Store` and `ShopperAccount`.

- [ ] **Step 1: Write failing tests** in `storeContent.test.ts`: `slugify never returns cart, checkout or order` (input titles "Cart", "Checkout", "Order" each yield a different slug) and `validation rejects a stored page whose slug is cart, checkout or order` (same expectation style as the existing `preview` reserved-slug test).
- [ ] **Step 2:** Run `npx jest src/lib/__tests__/storeContent`; expected FAIL.
- [ ] **Step 3:** Add the three slugs to `RESERVED_SLUGS`; add the models. In `deleteOwner`/`ownerRowCount` delete or count this owner's order items, orders, cart items and carts before shopper accounts (order matters: orders restrict account deletes).
- [ ] **Step 4:** `npx prisma generate`, `bash scripts/test-db.sh` (guarded `sorocart_test` only; expect "in sync"), `npx jest src/lib/__tests__/storeContent` (expect PASS), then `npx playwright test fixtures --project=desktop` with the dev app container stopped (expect pass). Commit later per the ledger ruling below.

### Task 2: Money and cart pricing

**Files:**
- Create: `src/lib/money.ts`, `src/lib/shopper/cartPricing.ts`
- Test: `src/lib/__tests__/money.test.ts`, `src/lib/shopper/__tests__/cartPricing.test.ts`

**Interfaces:**
- Produces: `toMoney(value: number): Prisma.Decimal` (rounds half up to 7 places; throws on non-finite or negative); `formatMoney(value: Prisma.Decimal): string` (trims trailing zeros to a minimum of 2 decimals, e.g. `"12.50"`, `"0.0000001"`); `priceCart(lines: { productId: string; quantity: number }[], products: ProductRow[]): PricedCart` where `ProductRow = { id; name; imageUrl: string | null; priceAmount: number; priceAssetCode: string; inventory: number }` and `PricedCart = { lines: PricedLine[]; total: Prisma.Decimal | null; assetCode: string | null; issues: CartIssue[] }`; `PricedLine = { productId; name; imageUrl; unitPrice: Prisma.Decimal; assetCode; quantity; available: number; lineTotal: Prisma.Decimal }`; `CartIssue = { productId: string | null; code: 'missing' | 'out-of-stock' | 'insufficient-stock' | 'mixed-assets'; message: string }`.

- [ ] **Step 1: Write failing tests:** `toMoney rounds half up at 7 places` (`0.12345675` → `0.1234568`), `toMoney(0.1)+toMoney(0.2) equals 0.3 exactly`, rejects NaN/Infinity/negative; `formatMoney` cases above; `priceCart` totals exact (3 × 0.1 = 0.3), flags `missing` (product not found; the line is dropped from `lines`), `out-of-stock`, `insufficient-stock` (quantity above inventory; line kept with `available`), `mixed-assets` (total and assetCode `null`), empty cart gives `total` null.
- [ ] **Step 2:** Run `npx jest src/lib/__tests__/money src/lib/shopper/__tests__/cartPricing`; expected FAIL.
- [ ] **Step 3:** Implement with `Prisma.Decimal`.
- [ ] **Step 4:** Re-run; expected PASS.

### Task 3: Cart storage, merge and view

**Files:**
- Modify: `src/lib/auth/session.ts` (add `'cart'` to `CookieKind`)
- Create: `src/lib/shopper/cart.ts`
- Modify: `src/lib/shopper/__tests__/fakeShopperDb.ts` (carts, items, products)
- Test: `src/lib/shopper/__tests__/cart.test.ts`

**Interfaces:**
- Consumes: Task 2 `priceCart`/`ProductRow`; `getShopperSession` from sign-in; `tokenHash`, `randomToken`.
- Produces:
  - `type CartOwner = { kind: 'account'; accountId: string } | { kind: 'guest'; token: string | null }`.
  - `loadCartOwner(request: Request, storeId: string): Promise<{ owner: CartOwner; clearGuestCookie: boolean }>`: a shopper session whose account belongs to `storeId` gives an account owner; a session for another store is treated as a guest.
  - `addToCart(owner: CartOwner, storeId: string, productId: string, quantity: number): Promise<{ cartView: CartView; newGuestToken?: string }>`: adds, caps at stock (`ApiError(409, "Only N left.")` if already at stock, `404` for a product not in this store, `400` for an invalid quantity or more than 50 lines, `409` when the product's asset differs from the cart's).
  - `setQuantity(owner, storeId, productId, quantity)`: quantity `0` removes; above stock is capped with the same 409 rule.
  - `getCartView(owner: CartOwner, storeId: string): Promise<CartView>` where `CartView = { lines: { productId; name; imageUrl; unitPrice: string; assetCode; quantity; available; lineTotal: string }[]; total: string | null; assetCode: string | null; itemCount: number; issues: CartIssue[] }`.
  - `mergeGuestCart(token: string, accountId: string, storeId: string): Promise<void>` (idempotent; quantities add and cap at stock; guest cart deleted).
  - Each cart write removes up to 100 carts whose `updatedAt` is older than 30 days.

- [ ] **Step 1: Write failing tests** (fake DB, products seeded): `a guest add creates a cart and returns a new token whose hash is stored`, `adding the same product again increases the quantity and caps at stock`, `adding beyond stock is a 409 and changes nothing`, `a product from another store is a 404`, `invalid quantities (0 on add, -1, 1.5, 100, "3") are 400 and change nothing`, `the 51st distinct line is rejected`, `a different asset than the cart's is a 409`, `setQuantity 0 removes the line`, `getCartView prices from current product rows and flags missing/out-of-stock/insufficient`, `mergeGuestCart adds quantities, caps at stock, deletes the guest cart, and a second call is a no-op`, `a session for another store is treated as a guest`, `stale carts (older than 30 days) are removed on write`.
- [ ] **Step 2:** Run `npx jest src/lib/shopper/__tests__/cart`; expected FAIL.
- [ ] **Step 3:** Implement. Money fields never go through floats beyond `toMoney`.
- [ ] **Step 4:** Re-run plus `npx tsc --noEmit`; expected PASS. Commit later per ledger.

### Task 4: Cart API routes

**Files:**
- Create: `src/app/api/shopper/cart/route.ts`, `src/app/api/shopper/cart/items/route.ts`
- Test: `src/app/api/shopper/__tests__/cart-routes.test.ts`

**Interfaces:**
- Consumes: Task 3 functions; `requireOrigin`, `apiRoute`, `readJson`, `setAuthCookie`.
- Produces: `GET /api/shopper/cart?store={publicKey}` → `{ cart: CartView }` (merges a guest cart into a signed-in account first and clears the `cart` cookie); `POST /api/shopper/cart/items` body `{ store, productId, quantity }` adds → `{ cart }` and sets the `cart` cookie when a guest token was created; `PATCH /api/shopper/cart/items` body `{ store, productId, quantity }` sets → `{ cart }`. Unknown or unpublished store: 404.

- [ ] **Step 1: Write failing tests:** `GET returns an empty cart for a stranger without creating one`, `POST creates a guest cart and sets a Lax HttpOnly sorocart-cart cookie`, `PATCH changes the quantity and 0 removes`, `a signed-in shopper's cart is separate from a guest's and a guest cookie is merged and cleared on the next GET`, `POST/PATCH reject a foreign Origin (403)`, `a body price/total field is ignored`, `an unpublished store is a 404`, `responses are private, no-store`.
- [ ] **Step 2:** Run `npx jest src/app/api/shopper/__tests__/cart-routes`; expected FAIL.
- [ ] **Step 3:** Implement routes (`export const dynamic = 'force-dynamic'`).
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 5: Checkout and orders

**Files:**
- Create: `src/lib/shopper/checkout.ts`, `src/app/api/shopper/checkout/route.ts`, `src/app/api/shopper/orders/[number]/route.ts`
- Test: `src/lib/shopper/__tests__/checkout.test.ts`, `src/app/api/shopper/__tests__/checkout-routes.test.ts`

**Interfaces:**
- Consumes: Task 3 cart reads, Task 2 pricing, shopper session.
- Produces:
  - `parseContact(input: unknown): { name: string; email: string; phone: string; address: string }` (trims; throws `ApiError(400, <field message>)` per the limits above; never echoes the value).
  - `placeOrder(accountId: string, storeId: string, contact: Contact): Promise<{ number: number }>`: one `prisma.$transaction`: load the account's cart and products, re-price, reject empty (`400`), mixed assets (`409`), missing or short items (`409` with `{ issues }`, nothing changed); for each line `product.updateMany({ where: { id, storeId, inventory: { gte: quantity } }, data: { inventory: { decrement: quantity } } })` and require `count === 1`; `store.update({ data: { orderCounter: { increment: 1 } } })` for the order number; create `Order` (PENDING, total, contact) and `OrderItem` snapshots; delete the cart.
  - `getOrderView(accountId: string, storeId: string, number: number): Promise<OrderView | null>` where `OrderView = { number; status; assetCode; total: string; createdAt: string; name; email; phone; address; items: { name; unitPrice: string; quantity; lineTotal: string }[] }`; `null` unless the order belongs to that account and store.
  - `POST /api/shopper/checkout` body `{ store, name, email, phone, address }` → `201 { number }`; requires a shopper session for that store (else 401). `GET /api/shopper/orders/{number}?store=` → `{ order }` or 404.

- [ ] **Step 1: Write failing tests:** `parseContact accepts valid input, trims, and rejects each field over/under its limit and bad email/phone`, `placeOrder creates a Pending order with server prices, subtracts stock, numbers per store (1 then 2) and empties the cart`, `placeOrder ignores price fields the caller could try to pass` (contact object with extra `total`/`status` keys), `an empty cart is 400`, `a mixed-asset cart is 409`, `a product whose stock fell since adding is 409 with an issue and stock is unchanged`, `a deleted product is 409`, `a failed line rolls back earlier lines' stock changes` (simulated by the second line failing), `order numbers are per store`, `getOrderView returns null for another account, another store, or an unknown number`, route tests for 401 signed out, foreign Origin 403, invalid contact 400 without echoing values, `201` success, and `404` for another shopper's order number.
- [ ] **Step 2:** Run `npx jest src/lib/shopper/__tests__/checkout src/app/api/shopper/__tests__/checkout-routes`; expected FAIL.
- [ ] **Step 3:** Implement. Note: the in-memory fake cannot prove concurrency; Task 9 covers the race against Postgres.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 6: Client cart state and Add to cart

**Files:**
- Create: `src/hooks/useCart.tsx`
- Modify: `src/components/builder/ProductCard.tsx`, `src/components/storefront/ShopperSignIn.tsx`, `src/components/storefront/StorefrontView.tsx`
- Test: `src/hooks/__tests__/useCart.test.tsx`, `src/components/builder/__tests__/ProductCard.test.tsx` (extend), `src/components/storefront/__tests__/ShopperSignIn.test.tsx` (extend)

**Interfaces:**
- Produces: `CartProvider({ publicKey, children })` and `useCart(): { cart: CartView | null; itemCount: number; add: (productId: string) => Promise<void>; setQuantity: (productId: string, quantity: number) => Promise<void>; refresh: () => Promise<void>; error: string | null; busyId: string | null } | null` (`null` outside a provider, so the builder canvas and owner preview show no cart controls). The provider loads `GET /api/shopper/cart` on mount; `add` POSTs and replaces `cart`; errors set `error` with the server message.
- `ProductCard`: when `useCart()` is non-null and `product.inventory > 0`, shows an "Add to cart" button (`aria-label` `Add {name} to cart`); while busy it is disabled; `error` shows in a `role="alert"` under it. No button otherwise.
- `ShopperSignIn` also renders a "Cart (n)" link to `/store/{publicKey}/cart` when inside a provider. `StorefrontView` wraps its content in `CartProvider` only when `preview` is false.

- [ ] **Step 1: Write failing tests:** `useCart loads the cart, add posts and updates the count, errors surface the server message`, `useCart is null outside a provider`, `ProductCard shows Add to cart only inside a provider and only when in stock, calls add, and is disabled while busy`, `ShopperSignIn shows Cart (2) linking to the cart page inside a provider`, `StorefrontView in preview mode makes no cart request`.
- [ ] **Step 2:** Run `npx jest src/hooks/__tests__/useCart src/components/builder/__tests__/ProductCard src/components/storefront`; expected FAIL.
- [ ] **Step 3:** Implement; existing `ProductCard` and `StorefrontView` tests keep passing (add a `fetch` stub where a provider mounts, as done for the sign-in control).
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 7: Cart, checkout and confirmation pages

**Files:**
- Create: `src/components/storefront/ShopperPage.tsx`, `CartPanel.tsx`, `CheckoutForm.tsx`, `OrderConfirmation.tsx`; `src/app/store/[publicKey]/cart/page.tsx`, `checkout/page.tsx`, `order/[number]/page.tsx`
- Modify: `src/components/storefront/StorefrontView.tsx` (optional `custom?: React.ReactNode` that replaces the page content area)
- Test: one `__tests__` file per new component

**Interfaces:**
- Produces: `ShopperPage({ publicKey, children })` loads the published store with `usePublishedStore` and renders `StorefrontView` with `custom={children}` (so the theme, navigation and sign-in control match the store); `CartPanel({ publicKey })` lists lines (name, unit price, quantity stepper via `setQuantity`, remove, line total), the total with asset code, per-line issue messages, a "Proceed to checkout" link (disabled/hidden when there are issues or the cart is empty) and an empty state with a link back to the store; `CheckoutForm({ publicKey })` shows a sign-in prompt (reusing `useShopper`) when signed out, else a form with labelled name, email, phone and address fields (prefilled name/email), inline field errors, a submit that POSTs `/api/shopper/checkout`, then navigates to `/store/{key}/order/{number}`; a 409 shows the server's issues and offers a link back to the cart; `OrderConfirmation({ publicKey, number })` shows "Order #N placed", the status "Pending", the lines, total and the contact details as plain text, and a note that payment is not collected yet.

- [ ] **Step 1: Write failing tests** per component: `CartPanel renders lines and total, changes quantity, removes, shows issues, hides checkout when empty or flagged`; `CheckoutForm asks a signed-out shopper to sign in, validates each field before sending, shows server issues on 409, navigates on success`; `OrderConfirmation shows the order as text (markup in the name renders literally) and a not-found message for a 404`; `StorefrontView custom replaces the page content`.
- [ ] **Step 2:** Run `npx jest src/components/storefront`; expected FAIL.
- [ ] **Step 3:** Implement with the existing shadcn `Button`, `Input`, `Label`, `Textarea` and `Alert`; pages are thin server components passing params.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 8: Caching rules for cart and order routes

**Files:**
- Modify: nothing expected (`/api/shopper/*` is already `no-store` and network-only from the sign-in slice); confirm and extend the test
- Test: extend `tests/e2e/shopper-caching.spec.ts`

- [ ] **Step 1:** Add failing-first cases to the existing service-worker spec: after adding to the cart and placing an order, offline fetches of `/api/shopper/cart`, `/api/shopper/cart/` and `/api/shopper/orders/1` (with `?store=`) return no cached body, and `caches` holds no `/api/shopper` or `/store/{key}/(cart|checkout|order)` entry.
- [ ] **Step 2:** Run `npx playwright test shopper-caching --project=desktop`; if it fails because the cart or order **pages** are cached, add `/store/[^/]+/(cart|checkout|order)(/|$)` to the `NetworkOnly` matcher and the `no-store` header sources in `next.config.js`. Expected final: PASS.

### Task 9: Browser tests

**Files:**
- Create: `tests/e2e/shopper-cart.spec.ts`, `tests/e2e/shopper-checkout.spec.ts`
- Modify: `tests/e2e/helpers/db.ts` (helpers: `productInventory(productId)`, `orderCount(publicKey)`)

**Interfaces:** Consumes `fakeGoogle`, `owner` fixture, `withOwner`, `StoreApi.addProduct/saveDraft/publish`.

- [ ] **Step 1: Write the specs** (each in desktop and mobile): `a guest adds products, sees the cart with exact totals, changes quantity and removes a line`; `the cart survives a reload and follows the shopper after Google sign-in (guest cart merges)`; `Add to cart is hidden for an out-of-stock product and in the owner preview`; `adding more than the stock is refused with a message`; `a price change or stock drop after adding is shown in the cart and blocks checkout until fixed`; `a signed-in shopper checks out with valid details and sees Order #1 Pending, the product stock drops, and the cart is empty`; `invalid contact details show field errors and create no order`; `a signed-out shopper is asked to sign in at checkout and returns to checkout afterwards`; `two shoppers race for the last unit: exactly one order is created and stock is 0` (two browser contexts or two API request contexts, both signed in via the fake Google, `Promise.all` on `POST /api/shopper/checkout`; one 201 and one 409; `productInventory` is 0; `orderCount` is 1); `a shopper cannot read another shopper's order or another store's order by number (404)`; `a request body with its own price or status is ignored` (API-level: tamper `price` on add and `total`/`status` on checkout, assert server price and PENDING); `contact details with markup render as text on the confirmation page`; `cart, checkout and confirmation pages have no axe violations in light and dark themes and no horizontal overflow at 375px`.
- [ ] **Step 2:** Run `npx playwright test shopper-cart shopper-checkout`; expected: fails until Tasks 1–8 are done; all pass after.
- [ ] **Step 3:** Fix real defects in Tasks 1–8; never weaken assertions.

### Task 10: Docs and full gate

**Files:**
- Create: `docs/shopper-cart-and-orders.md`
- Modify: `docs/git-strategy.md` (mark `feature/cart-checkout` built), `docs/testing.md` (new specs), `docs/shopper-authentication.md` (link)

- [ ] **Step 1:** Write the doc: data model, cart cookie and merge rules, pricing and rounding, the checkout transaction, order statuses (only Pending exists until slices 3 and payment), what personal data is stored and who can read it, limits, and the known gaps (no payment, no rate limiter, pending orders hold stock until slice 3's Cancel, no data erasure tooling).
- [ ] **Step 2:** With the dev app container stopped and Postgres running, run `npm run test:ui` (builds; needs the owner's approval for the commit). Expected: tsc, unit tests and all browser tests pass.
- [ ] **Step 3:** Ask the owner before any schema push to the development database, push, PR or merge.

---

## Self-review

- **Spec coverage:** server cart with guest cookie and merge (3, 4); server pricing, exact decimals (2, 5); transactional stock and per-store numbering (1, 5, 9 race); checkout fields and limits (5, 7); order confirmation visible only to the placing shopper (5, 7); privacy and caching (8); reserved slugs (1); Add to cart hidden in preview/builder (6). The owner's Orders list, Mark fulfilled and Cancel belong to slice 3; payment to the payment phase.
- **Type consistency:** `CartView`, `CartIssue`, `PricedCart` and `OrderView` are defined once (Tasks 2, 3, 5) and consumed by name in 4, 6 and 7.
- **Proportion:** signatures, test names and values only; bodies are left to the implementer.
