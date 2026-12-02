# Stellar Payment (Slice 1: detection, settings and the payment panel) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shopper can pay a placed order in XLM or USDC on the Stellar Testnet by scanning a QR code or copying the address and memo, and the order becomes **Paid** by itself. The owner sets a receiving address and sees which orders are paid. (The Pay with Freighter button is slice 2.)

**Architecture:** Each order gets a unique text memo at checkout. A server-side verifier asks Horizon for the receiving address's recent payments joined with their transactions, and settles unpaid orders whose memo, asset and amount match. It runs when someone looks (the shopper's payment panel polls; the owner's Orders list settles first), throttled per store through a database timestamp claim. No background worker.

**Tech Stack:** Next.js 14 route handlers, Prisma, `@stellar/stellar-sdk` (address validation only), `fetch` to Horizon, React, Jest, Playwright, plus one new dependency, a QR encoder (pinned), loaded on demand.

**Spec:** `docs/superpowers/archive/specs/2026-11-17-stellar-payment-design.md`. Builds on `docs/shopper-cart-and-orders.md` and `docs/owner-orders.md`. Branch: `feature/stellar-payment`, off `origin/develop`.

## Global Constraints

- Testnet only: payments are disabled (nothing payable) unless `NEXT_PUBLIC_STELLAR_NETWORK` is `testnet`. Network passphrase: `Test SDF Network ; September 2015`.
- USDC is matched by code **and** issuer. The issuer comes only from `STELLAR_USDC_ISSUER` (a valid public key); unset means USDC orders are not payable. XLM matches only a **native** asset: a credit asset whose code is "XLM" never matches.
- Amounts are compared as exact decimals (`Prisma.Decimal`), never floats. Overpayment counts; underpayment does not.
- Memo: text memo `SC-` plus 10 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`; unique per order (retry on collision). Memo types other than text never match.
- One transaction settles at most one order (`Order.paidTxHash` is unique). Settlement is a conditional update on `paymentStatus = UNPAID`.
- Horizon base URL comes from `STELLAR_HORIZON_URL` (default `https://horizon-testnet.stellar.org`). A non-HTTPS URL is honoured only when the app origin is loopback (the same rule as the Google test endpoints), so browser tests can use a fake Horizon and a deployed site cannot be redirected by a stray variable. Every Horizon call has a 10-second timeout; failures leave orders unpaid and never raise an error to a page.
- Throttle: at most one Horizon request per store every 5 seconds, claimed with a conditional `Store.lastPaymentCheckAt` update; at most 20 unpaid orders per check; at most 3 Horizon pages of 200.
- Payment details (memo, address, amount) go only to the placing shopper and the store's owner. All new routes use `apiRoute` (`private, no-store`), are network-only in the service worker, and POST/PATCH check the exact origin.
- The Stellar SDK is not imported in any client component in this slice; the QR encoder is loaded with a dynamic import when the payment panel opens.
- Builds, schema pushes to any database other than `sorocart_test`, merges and pushes need the owner's specific authorization. A change to what a user sees adds a browser test; `npm run test:ui` passes before each commit (never bypass the hook). The new dependency is pinned to an exact version, and `package-lock.json` changes are limited to it.

## Review Focus

- A credit asset with code `XLM` (or `USDC` from the wrong issuer) paid with the right memo and amount: does not settle.
- Right memo and amount but to a different address, from a failed transaction, with a non-text memo, or with a memo differing in case or by whitespace: does not settle.
- Two unpaid orders and one payment (or the same hash for two memos): at most one order settles; the same hash can never settle a second order.
- Amount `0.0000001` short, exactly equal, and large overpayment; amounts with 7 decimals; Horizon returning amounts as strings with trailing zeros.
- A path payment (swap) that delivers the right asset and amount settles; one that delivers a different asset does not.
- An order the owner cancelled and that is then paid: becomes Paid, and the owner sees the refund warning.
- Horizon timing out, returning an error, malformed JSON, an empty page or 200 records of unrelated payments: orders stay unpaid and the page still loads.
- Two shopper or owner requests triggering a check at once: one Horizon request, and the order is settled once.
- A shopper opens another shopper's, another store's or an unknown order's payment details: 404. A signed-out visitor: 404/401, never details.
- Owner sets an invalid, muddled (lowercase, whitespace) or secret-key-shaped address (`S…`): rejected, and never echoed back in an error.
- Orders priced in another asset code, or created before this feature (no memo): shown as "the store will arrange payment", never as payable.

---

## File Structure

| File | Responsibility |
|---|---|
| `prisma/schema.prisma` (modify) | `PaymentStatus`; `Order` payment fields; `Store.paymentAddress`, `Store.lastPaymentCheckAt` |
| `src/lib/stellar/paymentConfig.ts` (create) | network gate, Horizon URL, USDC issuer |
| `src/lib/stellar/payment.ts` (create) | memo, payable asset, SEP-7 URI, matching rules (pure) |
| `src/lib/stellar/horizon.ts` (create) | Horizon requests (payments, account) |
| `src/lib/stellar/settle.ts` (create) | `settleStoreOrders`, `settleOrder` |
| `src/lib/shopper/checkout.ts` (modify) | memo at order creation |
| `src/lib/paymentSettings.ts` (create) | owner address get/set and warnings |
| `src/lib/shopper/orderPayment.ts` (create) | shopper payment view |
| `src/app/api/store/payment-settings/route.ts` (create) | owner settings |
| `src/app/api/shopper/orders/[number]/payment/route.ts` (create) | shopper payment details and status |
| `src/lib/ownerOrders.ts` (modify) | payment fields, settle before listing |
| `src/components/storefront/PaymentPanel.tsx`, `src/components/storefront/OrderConfirmation.tsx` (create/modify) | shopper panel |
| `src/components/builder/PaymentSettingsCard.tsx`, `OrdersPanel.tsx`, `src/app/orders/page.tsx` (create/modify) | owner UI |
| `tests/e2e/helpers/fakeHorizonServer.mjs`, `fakeHorizon.ts` (create); `playwright.config.ts`, `next.config.js`, `.env.example` (modify) | tests and wiring |
| `tests/e2e/stellar-payment.spec.ts` (create) | browser tests |
| `docs/stellar-payment.md` (create) | notes |

---

### Task 1: Schema and configuration

**Files:**
- Modify: `prisma/schema.prisma`, `.env.example`
- Create: `src/lib/stellar/paymentConfig.ts`
- Test: `src/lib/stellar/__tests__/paymentConfig.test.ts`

**Interfaces:**
- Produces schema: `enum PaymentStatus { UNPAID PAID }`; on `Order`: `paymentMemo String? @unique`, `paymentStatus PaymentStatus @default(UNPAID)`, `paidAt DateTime?`, `paidTxHash String? @unique`, `paidAmount Decimal? @db.Decimal(20, 7)`; on `Store`: `paymentAddress String?`, `lastPaymentCheckAt DateTime?`.
- Produces: `NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015'`; `paymentsEnabled(): boolean` (network is `testnet`); `horizonBaseUrl(): string` (see constraints; trailing slash removed); `usdcIssuer(): string | null` (valid Ed25519 public key or null).

- [ ] **Step 1: Write failing tests:** `payments are enabled only on testnet`, `horizonBaseUrl defaults to the Testnet Horizon`, `an https STELLAR_HORIZON_URL is used and a trailing slash is removed`, `an http URL is used only when the app origin is loopback` (and a deployed https origin with an http URL falls back to the default), `usdcIssuer returns a valid key and null for unset, malformed or secret-key-shaped values`.
- [ ] **Step 2:** Run `npx jest src/lib/stellar/__tests__/paymentConfig`; expected FAIL.
- [ ] **Step 3:** Add the schema changes and `STELLAR_USDC_ISSUER=""` (with a comment that it must be set to the Testnet USDC issuer, confirmed from Circle's documentation) and `STELLAR_HORIZON_URL` notes to `.env.example`; implement the config module.
- [ ] **Step 4:** `npx prisma generate`, `bash scripts/test-db.sh` (guarded `sorocart_test` only; expect "in sync"); re-run the tests; expect PASS. Commit later per the ledger ruling.

### Task 2: Pure payment helpers

**Files:**
- Create: `src/lib/stellar/payment.ts`
- Test: `src/lib/stellar/__tests__/payment.test.ts`

**Interfaces:**
- Produces:
  - `newPaymentMemo(): string` (format above).
  - `payableAsset(assetCode: string): 'XLM' | 'USDC' | null` (case-insensitive compare of the trimmed code).
  - `buildPaymentUri(p: { destination: string; amount: string; memo: string; asset: 'XLM' | 'USDC'; usdcIssuer: string | null }): string`: `web+stellar:pay?destination=…&amount=…&memo=…&memo_type=MEMO_TEXT&network_passphrase=<encoded>` plus `asset_code=USDC&asset_issuer=…` for USDC; every value URL-encoded.
  - `type HorizonPayment = { transactionHash: string; transactionSuccessful: boolean; createdAt: string; type: 'payment' | 'path_payment_strict_receive' | 'path_payment_strict_send'; to: string; asset: { native: true } | { native: false; code: string; issuer: string }; amount: string; memoType: string | null; memo: string | null }`.
  - `paymentSettles(payment: HorizonPayment, order: { paymentMemo: string; total: Prisma.Decimal; asset: 'XLM' | 'USDC' }, ctx: { destination: string; usdcIssuer: string | null }): boolean`: true only when all matching rules in the design hold (successful, text memo exactly equal, operation type allowed, `to` equals destination, asset equals the order's asset with native for XLM and code+configured issuer for USDC, amount received at least the total).

- [ ] **Step 1: Write failing tests:** memo format, alphabet and uniqueness over 1,000 draws; `payableAsset` maps `xlm`, ` USDC `, `Usdc` and rejects `EURC`, ``, `XLMX`; URI for XLM and USDC (decoded round trip, `memo_type=MEMO_TEXT`, passphrase present, no `asset_code` for XLM); and `paymentSettles` cases from the Review Focus: exact amount, 0.0000001 short, large overpay, trailing-zero strings, credit asset coded `XLM`, USDC from the wrong issuer, wrong destination, failed transaction, memo type `id`/`hash`/`return`, memo with different case or surrounding space, path payments delivering the right and the wrong asset.
- [ ] **Step 2:** Run `npx jest src/lib/stellar/__tests__/payment`; expected FAIL.
- [ ] **Step 3:** Implement with `Prisma.Decimal` for amounts.
- [ ] **Step 4:** Re-run plus `npx tsc --noEmit`; expected PASS.

### Task 3: Horizon client

**Files:**
- Create: `src/lib/stellar/horizon.ts`
- Test: `src/lib/stellar/__tests__/horizon.test.ts`

**Interfaces:**
- Consumes: Task 1 config; Task 2 `HorizonPayment`.
- Produces:
  - `fetchRecentPayments(address: string, opts: { sinceMs: number }): Promise<HorizonPayment[]>`: requests `GET {base}/accounts/{address}/payments?order=desc&limit=200&include_failed=false&join=transactions`, follows `_links.next` for at most 3 pages and stops when a page's oldest payment is older than `sinceMs`; normalizes records (skipping any that are malformed or lack a joined transaction); each request has `AbortSignal.timeout(10000)`; any HTTP, network or JSON failure returns what was gathered so far, or `[]`.
  - `fetchAccountStatus(address: string): Promise<{ exists: boolean; usdcTrustline: boolean | null } | null>`: `GET {base}/accounts/{address}`; 404 → `{ exists: false, usdcTrustline: null }`; success reads `balances` for a credit asset with code `USDC` and the configured issuer; any other failure → `null`.

- [ ] **Step 1: Write failing tests** (mock `global.fetch`): `normalizes a payment record joined with its transaction`, `normalizes path payment records (amount received)`, `skips malformed records and records without a transaction`, `follows next pages up to 3 and stops once older than sinceMs`, `returns what it has when a later page fails`, `a timeout, a non-200 and invalid JSON give an empty list`, `request URL and query are exactly as specified`, `account status: exists with and without the USDC trustline, 404 means missing, errors mean null`.
- [ ] **Step 2:** Run `npx jest src/lib/stellar/__tests__/horizon`; expected FAIL.
- [ ] **Step 3:** Implement. Note for the builder: before relying on it, send one Testnet transaction of each kind (payment, path payment) and record real Horizon JSON in the test fixtures, confirming that `amount` is the amount received.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 4: Settling orders

**Files:**
- Create: `src/lib/stellar/settle.ts`
- Test: `src/lib/stellar/__tests__/settle.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3; Prisma `store`, `order`.
- Produces: `settleStoreOrders(storeId: string): Promise<void>`: (1) return at once if payments are disabled; (2) claim the throttle with `store.updateMany({ where: { id: storeId, OR: [{ lastPaymentCheckAt: null }, { lastPaymentCheckAt: { lt: now - 5000ms } }] }, data: { lastPaymentCheckAt: now } })` and return if `count !== 1`; (3) load the store's destination (`paymentAddress` or the owner's `publicKey`) and up to 20 orders with `paymentStatus = UNPAID` and a memo (newest first); return if none; (4) `fetchRecentPayments(destination, { sinceMs: oldest order createdAt − 5 minutes })`; (5) for each order find the first matching payment (`paymentSettles`) whose hash is not already used by another order in this batch, and settle with `order.updateMany({ where: { id, paymentStatus: 'UNPAID' }, data: { paymentStatus: 'PAID', paidAt, paidTxHash, paidAmount } })`; a unique-violation on `paidTxHash` is swallowed. Never throws: all errors are caught.

- [ ] **Step 1: Write failing tests** (mock prisma and `horizon`): `skips everything when payments are disabled`, `does nothing when the throttle claim fails`, `settles an order with a matching payment and records hash, time and amount`, `settles several orders from one Horizon request`, `leaves an order unpaid for each non-matching case` (reuse a few from Task 2), `one payment never settles two orders and the same hash is not reused`, `an already-paid order is not touched`, `a cancelled order that is paid is settled`, `uses the store's paymentAddress, else the owner's wallet`, `at most 20 orders are checked`, `a Horizon failure or an error from prisma is swallowed`, `a unique violation on paidTxHash is swallowed`.
- [ ] **Step 2:** Run `npx jest src/lib/stellar/__tests__/settle`; expected FAIL.
- [ ] **Step 3:** Implement to the description.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 5: Memo at checkout and the shopper payment view

**Files:**
- Modify: `src/lib/shopper/checkout.ts` (in `placeOrder`, set `paymentMemo` when `paymentsEnabled()` and `payableAsset(assetCode)` is set; retry the transaction body up to 3 times on a unique-violation of the memo)
- Create: `src/lib/shopper/orderPayment.ts`, `src/app/api/shopper/orders/[number]/payment/route.ts`
- Test: extend `src/lib/shopper/__tests__/checkout.test.ts`; create `src/lib/shopper/__tests__/orderPayment.test.ts`, `src/app/api/shopper/__tests__/payment-route.test.ts`

**Interfaces:**
- Produces: `getOrderPayment(accountId: string, storeId: string, number: number): Promise<OrderPaymentView | null>` where `OrderPaymentView = { payable: boolean; paymentStatus: 'UNPAID' | 'PAID'; assetCode: string; amount: string; destination: string | null; memo: string | null; network: 'testnet'; networkPassphrase: string; usdcIssuer: string | null; paidAt: string | null; txHash: string | null; uri: string | null }`; it runs `settleStoreOrders(storeId)` first when the order is unpaid and payable, then reads the order; `null` unless the order belongs to that account and store. `payable` is true only when payments are enabled, the order has a memo and (for USDC) the issuer is configured.
- Route: `GET /api/shopper/orders/{number}/payment?store=` → `{ payment }` or 404 `Order not found`.

- [ ] **Step 1: Write failing tests:** checkout: `an XLM order gets a memo and UNPAID status`, `a USDC order gets a memo`, `an order in another asset code gets no memo`, `no memo when payments are disabled`, `a memo collision retries and then succeeds`; `getOrderPayment`: `returns payable details with a correct URI for XLM and USDC`, `settles first when unpaid and shows PAID with time and hash afterwards`, `not payable without a memo, for another asset, with USDC and no configured issuer`, `null for another account, another store or an unknown number`; route: `404 signed out / other shopper / bad number`, `200 private no-store for the placing shopper`.
- [ ] **Step 2:** Run those tests; expected FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run plus the existing checkout tests plus tsc; expected PASS.

### Task 6: Owner payment settings

**Files:**
- Create: `src/lib/paymentSettings.ts`, `src/app/api/store/payment-settings/route.ts`
- Test: `src/lib/__tests__/paymentSettings.test.ts`, `src/app/api/store/__tests__/payment-settings.test.ts`

**Interfaces:**
- Produces: `getPaymentSettings(publicKey: string): Promise<{ address: string; isDefault: boolean; warnings: string[] }>`; `setPaymentAddress(publicKey: string, address: unknown): Promise<{ address: string; isDefault: boolean }>`. `address` must be a string that is a valid Ed25519 public key (`StrKey.isValidEd25519PublicKey`, uppercase, 56 characters, exactly as given, no trimming surprises: surrounding whitespace is trimmed, anything else invalid is a 400 `Enter a valid Stellar address (it starts with G).` that never echoes the input); `null` or an empty string resets to the default. A store is created on first save like product writes do. `warnings` (advisory, from `fetchAccountStatus`): `This account does not exist on the network yet. Fund it before taking payments.` and `This account has no USDC trustline, so it cannot receive USDC.` (only when the issuer is configured); a Horizon failure adds none.
- Routes: `GET`/`PATCH /api/store/payment-settings` (body `{ address }`), wallet session required (401), exact origin on PATCH, bounded body (1024 bytes).

- [ ] **Step 1: Write failing tests:** valid address saved and returned with `isDefault: false`; null/empty resets to the owner's wallet with `isDefault: true`; invalid, lowercase, `S…` secret-shaped, too long and non-string values are 400 with no write and no echo; GET returns the default for a new owner; warnings for missing account and missing trustline, none when Horizon fails or the issuer is unset; routes 401, 403 on a foreign origin, private no-store.
- [ ] **Step 2:** Run those tests; expected FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run plus tsc; expected PASS.

### Task 7: Payment fields in the owner's orders

**Files:**
- Modify: `src/lib/ownerOrders.ts` (`OwnerOrderView` gains `paymentStatus: 'UNPAID' | 'PAID'`, `paidAt: string | null`, `paidTxHash: string | null`, `payable: boolean`; `listOwnerOrders` calls `settleStoreOrders(storeId)` before reading)
- Test: extend `src/lib/__tests__/ownerOrders.test.ts`

- [ ] **Step 1: Write failing tests:** `the list includes payment status, paid time and hash`, `settling runs before the orders are read` (assert call order), `a settle failure still returns the list`, `payable is false for orders without a memo`.
- [ ] **Step 2:** Run `npx jest src/lib/__tests__/ownerOrders`; expected FAIL. **Step 3:** Implement (mock `@/lib/stellar/settle` in existing tests). **Step 4:** Re-run plus tsc; expected PASS.

### Task 8: Owner and shopper UI

**Files:**
- Create: `src/components/storefront/PaymentPanel.tsx`, `src/components/builder/PaymentSettingsCard.tsx`, `src/hooks/usePaymentSettings.ts`
- Modify: `src/components/storefront/OrderConfirmation.tsx`, `src/components/builder/OrdersPanel.tsx`, `src/app/orders/page.tsx`, `package.json` and `package-lock.json` (the QR encoder, pinned: run `npm view qrcode version`, install that exact version with `npm install --save-exact`, and add its types as an exact-pinned dev dependency; no other lockfile changes)
- Test: a `__tests__` file per component and hook; extend `src/app/orders/__tests__/page.test.tsx`

**Interfaces:**
- Produces: `PaymentPanel({ publicKey, number })`: fetches the payment view, then every 5 seconds while unpaid and payable, for at most 15 minutes ("Still waiting? Reload this page to keep checking."); shows amount and asset, the address and memo each with a copy button, the warning "Include the memo exactly, or the store cannot match your payment.", a QR code (dynamic `import('qrcode')`, rendered as an image with the `uri` as its text alternative description via a `title`/`aria-label` of "QR code to pay order #N") and a "Waiting for payment…" `role="status"`; when paid: "Paid" with the transaction hash and time; when not payable: "The store will contact you to arrange payment."; fetch failures show a retry message without clearing details already shown. `PaymentSettingsCard`: address field (label "Receiving address"), the default noted, **Save** and **Use my sign-in wallet**, warnings as text, errors in a `role="alert"`, a toast on save. `OrdersPanel` shows **Paid** / **Unpaid** as text on payable orders (not for non-payable ones), the transaction hash and time when paid, and, for a `CANCELLED` order that is `PAID`, "Cancelled but paid. Refund the shopper."
- Existing copy "Payment is not collected yet" on the confirmation and owner pages changes to match: it shows only when the order is not payable.

- [ ] **Step 1: Write failing tests:** panel states (loading, unpaid with QR/address/memo/copy, polling stops when paid and after 15 minutes, not payable, error and retry, markup-safe text); copy buttons write to the clipboard and say "Copied"; settings card (loads, saves, resets, shows warnings and errors, rejects nothing client-side beyond non-empty trimming); OrdersPanel badges and the refund warning; the page renders the card above the orders only for a connected wallet; confirmation page mounts the panel.
- [ ] **Step 2:** Run `npx jest src/components src/app/orders src/hooks`; expected FAIL.
- [ ] **Step 3:** Implement (existing shadcn components). The owner needs to approve the dependency before `npm install`.
- [ ] **Step 4:** Re-run plus tsc and `npm run lint`; expected PASS.

### Task 9: Fake Horizon and browser wiring

**Files:**
- Create: `tests/e2e/helpers/fakeHorizonServer.mjs`, `tests/e2e/helpers/fakeHorizon.ts`
- Modify: `playwright.config.ts`, `.env.example`
- Test: `tests/e2e/stellar-fake-horizon.spec.ts`

**Interfaces:**
- Produces: a stand-in Horizon on port 3102 serving `GET /accounts/{id}` (200 with `balances` per the test's setup, or 404), `GET /accounts/{id}/payments` (records joined with transactions, honouring `order`, `limit`, `include_failed` and `cursor`) and control endpoints; `fakeHorizon.addPayment(request, { to, amount, asset: 'native' | { code, issuer }, memo, memoType?, successful?, hash?, type? })`, `fakeHorizon.setAccount(request, address, { exists, usdcIssuer? })`, `fakeHorizon.fail(request, true|false)` (every Horizon request returns 500). State is held per test session by a cookie, as in the fake Google, so parallel tests never share payments. The app's Playwright server gets `STELLAR_HORIZON_URL=http://localhost:3102` and `STELLAR_USDC_ISSUER=` a fixed valid test public key.
- Because the app server calls Horizon without the test's cookie, state is keyed by the receiving address (each test uses a fresh random address), not by cookie; document this in the file.

- [ ] **Step 1:** Write the self-test spec: `the fake returns added payments newest first with their transactions`, `payments are separate per address`, `a missing account is a 404`, `fail mode returns 500`.
- [ ] **Step 2:** Run `npx playwright test stellar-fake-horizon --project=desktop`; expected FAIL. **Step 3:** Implement. **Step 4:** Re-run; expected PASS.

### Task 10: Browser tests

**Files:**
- Create: `tests/e2e/stellar-payment.spec.ts`

**Interfaces:** Consumes the shopper helpers (`publishShop`, `placeShopperOrderKeepingSession`), `fakeHorizon`, the `owner` fixture. Each test gives the owner a fresh receiving address by saving payment settings, so payments in the fake never collide.

- [ ] **Step 1: Write the specs** (desktop and mobile): `the owner sets a receiving address, sees warnings for a missing account and a missing USDC trustline, and can reset to the default`; `an invalid or secret-key-shaped address is refused and never echoed`; `an XLM order shows the payment panel with the right amount, address, memo and a SEP-7 link`; `a USDC order includes the configured issuer in the link`; `a matching XLM payment marks the order Paid for the shopper (panel updates without a reload) and for the owner`; `a matching USDC payment does too`; `underpaying, a wrong memo, a wrong issuer, a credit asset named XLM, a failed transaction and a payment to another address do not settle`; `overpaying settles`; `one transaction cannot settle two orders`; `a cancelled order that is then paid shows the refund warning to the owner`; `Horizon failing leaves the order unpaid and the pages still load`; `another shopper, another store's owner and signed-out callers cannot read an order's payment details`; `an order in another asset code says the store will arrange payment`; `orders placed before payments existed (no memo) are not payable`; `the shopper panel and the owner's settings and badges have no axe violations in light and dark and do not overflow at phone width`; `the payment API and settings API are never served from a service-worker cache` (same pattern as `owner-orders.spec.ts`).
- [ ] **Step 2:** Run `npx playwright test stellar-payment --project=desktop`, then both projects; expected: fails until Tasks 1–9 are done; passes after.
- [ ] **Step 3:** Fix real defects in earlier tasks; never weaken assertions.

### Task 11: Caching rules, docs and full gate

**Files:**
- Modify: `next.config.js` (add `/api/store/payment-settings` and the shopper payment route to the no-store sources and network-only matcher if not already covered by the existing prefixes), `docs/git-strategy.md`, `docs/testing.md`, `docs/shopper-cart-and-orders.md`, `docs/owner-orders.md`
- Create: `docs/stellar-payment.md`

- [ ] **Step 1:** Write `docs/stellar-payment.md`: how a payment is matched, every rule from the design, the throttle, configuration (`STELLAR_USDC_ISSUER`, `STELLAR_HORIZON_URL`, network), the Testnet-only limit, what the owner and shopper see, known gaps (no auto-expiry or refunds, partial payments unsupported, no Freighter button until slice 2, check-on-read latency, per-store throttle is not a shared rate limiter) and the Testnet checks that were done (USDC issuer, path payment `amount`).
- [ ] **Step 2:** With the dev app container stopped and Postgres running, run `npm run test:ui` (builds; needs the owner's approval for the commit). Expected: tsc, unit tests and all browser tests pass.
- [ ] **Step 3:** Ask the owner before any schema push to the development database, push, PR or merge, and before installing the QR dependency if not yet approved.

---

## Self-review

- **Spec coverage:** receiving address and warnings (6, 8); unique memo (2, 5); matching rules incl. native vs credit asset, issuer, text memo, path payments, exact decimals, one transaction per order (2, 4); settle on read for shopper and owner with throttle and bounds (4, 5, 7); Paid badge and cancelled-but-paid warning (7, 8); SEP-7 QR on demand (2, 8); Testnet gate and loopback-only Horizon override (1); fake Horizon tests (9, 10); caching (11). The Freighter button, hash verification and the stubbed extension bridge belong to slice 2.
- **Type consistency:** `HorizonPayment` (Task 2) is produced by Task 3 and consumed by Task 4; `OrderPaymentView` (Task 5) feeds Task 8; `OwnerOrderView` additions (Task 7) feed `OrdersPanel`.
- **Proportion:** signatures, test names and values only; bodies are left to the implementer.
