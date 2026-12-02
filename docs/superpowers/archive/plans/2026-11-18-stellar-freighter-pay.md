# Pay with Freighter (Stellar payment slice 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shopper looking at an unpaid XLM or USDC order can press **Pay with Freighter**, approve the payment in Freighter, and see the order marked Paid straight away, verified by the server against Horizon.

**Architecture:** The browser builds the payment transaction with the Stellar SDK (loaded on demand), has Freighter sign it for Testnet, submits it to Horizon, then posts the transaction hash to `POST /api/shopper/orders/{number}/payment`. The server treats the hash only as a lookup key: it fetches that transaction from Horizon and applies the existing `paymentSettles` rules to the one order named. If the shortcut fails after submitting, the existing settle-on-read polling still catches the payment.

**Tech Stack:** Next.js 14 App Router, TypeScript, Prisma, `@stellar/stellar-sdk@17.4.0`, `@stellar/freighter-api@6.0.1` (both already dependencies), Jest, Playwright with the fake Horizon on port 3102.

**Spec:** [docs/superpowers/archive/specs/2026-11-17-stellar-payment-design.md](../specs/2026-11-17-stellar-payment-design.md) (slice 2, "Shopper side" last bullet, `verifyTransaction`, anti-goals). Slice 1 plan: [2026-11-17-stellar-payment.md](2026-11-17-stellar-payment.md).

## Global Constraints

- Testnet only: network passphrase `Test SDF Network ; September 2015` (`NETWORK_PASSPHRASE` in `src/lib/stellar/paymentConfig.ts`). Freighter on another network is refused before signing.
- Never mark an order paid on the shopper's say-so: the posted hash is only a lookup key; memo, destination, asset (code **and** configured issuer for USDC), amount ≥ total and success are all checked against Horizon by `paymentSettles`.
- Never hold, store or log a shopper's keys. Signing happens only inside Freighter.
- No test-only bypass in production code. Tests stub only the Freighter extension's message bridge and run against the fake Horizon.
- The Stellar SDK and Freighter API load only when the button is pressed (dynamic `import()`); nothing new is precached.
- No new dependencies and no schema change.
- The new POST requires the exact app origin (`requireOrigin`), uses `apiRoute` (`private, no-store`), and answers 404 to everyone but the placing shopper.
- The browser reaches Horizon at the URL the server chose (`horizonBaseUrl()`), so plain http is still only possible on a loopback app origin.
- UI copy is plain text; status is never shown by colour alone. A UI change adds browser tests; `npm run test:ui` passes before the commit.

## Review Focus

1. **Double press or a re-render mid-payment** must never submit two transactions: the button is disabled and guarded by a ref while a payment is in flight.
2. **The hash is posted before Horizon has indexed the transaction** (404 or no payments yet): the order stays unpaid, the panel says the payment was sent and keeps polling, and it turns Paid on a later poll.
3. **A hash for a real, successful transaction that pays a different order, store, or amount** changes nothing, and the same hash cannot settle a second order (unique `paidTxHash`).
4. **Freighter switched to the wrong account between access and signing** (signer address differs from the source account): refused with a message, nothing submitted.
5. **Submission times out** (Horizon 504) with the outcome unknown: the shopper is told not to pay again yet, and polling continues.

Each is pinned by a test in the owning task (marked *Review Focus n*).

---

## File Structure

- Modify `src/lib/stellar/horizon.ts`: add `fetchTransactionPayments(hash)`.
- Create `src/lib/stellar/verifyTransaction.ts`: `settleOrderWithTransaction`, the server half of the shortcut.
- Modify `src/lib/shopper/orderPayment.ts`: add `horizonUrl` to `OrderPaymentView`; add `confirmOrderPayment`.
- Modify `src/app/api/shopper/orders/[number]/payment/route.ts`: add `POST`.
- Create `src/lib/stellar/freighterPay.ts`: the browser half (build, sign, submit), with `FreighterPayError`.
- Modify `src/components/storefront/PaymentPanel.tsx`: the button, busy and error states.
- Modify `tests/e2e/helpers/fakeHorizonServer.mjs`, `fakeHorizon.ts`, `wallet.ts`: CORS, account sequence, transaction submission and lookup, bridge replies for signing and network details.
- Create `tests/e2e/stellar-freighter-pay.spec.ts`.
- Docs: `docs/stellar-payment.md`, the spec's status line, Phase 8 in `docs/git-strategy.md`.

---

### Task 1: Server verifies a reported transaction hash

**Files:**
- Modify: `src/lib/stellar/horizon.ts`
- Create: `src/lib/stellar/verifyTransaction.ts`
- Modify: `src/lib/shopper/orderPayment.ts`
- Modify: `src/app/api/shopper/orders/[number]/payment/route.ts`
- Test: `src/lib/stellar/__tests__/horizon.test.ts`, `src/lib/stellar/__tests__/verifyTransaction.test.ts`, `src/lib/shopper/__tests__/orderPayment.test.ts`, `src/app/api/shopper/__tests__/payment-route.test.ts` (extend whichever files already hold these suites)

**Interfaces:**
- Consumes: `paymentSettles`, `payableAsset`, `HorizonPayment` (`payment.ts`); `horizonBaseUrl`, `usdcIssuer`, `paymentsEnabled` (`paymentConfig.ts`); `getOrderPayment` (`orderPayment.ts`).
- Produces:
  - `fetchTransactionPayments(hash: string): Promise<HorizonPayment[] | null>`: `null` when Horizon failed or does not know the hash yet; `[]` when it has no payment operations.
  - `settleOrderWithTransaction(orderId: string, storeId: string, txHash: string): Promise<boolean>`: true only if this call recorded the order paid. Never throws.
  - `OrderPaymentView.horizonUrl: string | null` (set only when `payable`).
  - `confirmOrderPayment(accountId: string, storeId: string, number: number, txHash: string): Promise<OrderPaymentView | null>`.
  - `POST /api/shopper/orders/{number}/payment` with body `{ store: string, txHash: string }` → `200 { payment: OrderPaymentView }`; 400 `Invalid transaction` for a malformed hash; 404 `Order not found` as for GET.

- [ ] **Step 1: Write the failing tests**

`horizon.test.ts` (mock `fetch`):
- `fetchTransactionPayments` requests `${base}/transactions/${hash}` and `${base}/transactions/${hash}/payments?limit=200`, and returns the payment operations normalized with the first response's `successful`, `memo_type`, `memo`, `created_at`.
- returns `null` when either request is 404, 500, times out, or the body is malformed.
- ignores `create_account` and other non-payment records.

`verifyTransaction.test.ts` (mock `prisma` and `fetchTransactionPayments`, like `settle.test.ts`):
- a matching XLM payment: `order.updateMany` called with `where: { id, storeId, paymentStatus: 'UNPAID' }` and `data` `{ paymentStatus: 'PAID', paidAt: new Date(createdAt), paidTxHash: hash, paidAmount: Decimal(amount) }`; returns `true`.
- wrong memo, wrong destination, underpayment, wrong USDC issuer, a failed transaction: no update, `false`.
- *Review Focus 2*: `fetchTransactionPayments` → `null`: no update, `false`.
- *Review Focus 3*: the hash already recorded on another order (`order.findFirst({ where: { paidTxHash } })` returns a row): no Horizon call, `false`; `updateMany` throwing a unique violation: `false`, no throw.
- an order already `PAID`, without a memo, or in a non-payable asset: no Horizon call, `false`.
- payments disabled (`NEXT_PUBLIC_STELLAR_NETWORK=public`): `false`.

`orderPayment.test.ts`:
- `getOrderPayment` includes `horizonUrl: horizonBaseUrl()` when payable and `null` otherwise.
- `confirmOrderPayment` returns `null` for another shopper's order (same `where: { storeId, accountId, number }` scoping as `getOrderPayment`) without calling `settleOrderWithTransaction`; otherwise it calls it with the order's id and returns the fresh view.

`payment-route.test.ts`:
- POST without the app origin → 403 (`requireOrigin`).
- a `txHash` that is not 64 hex characters → 400 `Invalid transaction`, and `confirmOrderPayment` is not called.
- signed out, another store's session, or `confirmOrderPayment` → `null`: 404 `Order not found`.
- a valid call → 200 `{ payment }`, `Cache-Control: private, no-store`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx jest src/lib/stellar src/lib/shopper/__tests__/orderPayment.test.ts src/app/api/shopper/__tests__`
Expected: FAIL (`fetchTransactionPayments`, `settleOrderWithTransaction`, `confirmOrderPayment` not exported; POST not defined).

- [ ] **Step 3: Implement**

- `horizon.ts`: refactor `normalize(raw, tx?)` so the transaction can come from `raw.transaction` (existing join) or from a separately fetched transaction; `fetchTransactionPayments` fetches the transaction and its payments with the existing `getJson` (both via `horizonBaseUrl()`, hash passed through `encodeURIComponent`), and sets `transactionSuccessful` from the transaction's `successful`.
- `verifyTransaction.ts`: load the order (`id`, `storeId`, `paymentStatus`, `paymentMemo`, `total`, `assetCode`) and the store's destination (`paymentAddress ?? user.publicKey`, as `settle.ts` does); bail out cheaply before Horizon as the tests require; find the first payment with `paymentSettles`; conditional `updateMany`; wrap everything in try/catch returning `false`. Cancelled orders still settle (spec: "the money arrived").
- `orderPayment.ts`: add `horizonUrl`; `confirmOrderPayment` finds the order with `{ storeId, accountId, number }`, calls `settleOrderWithTransaction`, then returns `getOrderPayment(...)`.
- `route.ts`: `POST = apiRoute(...)` with `requireOrigin(request)`, `readJson(request, 4096)`, `publishedStoreId(body.store)`, the same session check as GET, hash check `/^[0-9a-f]{64}$/` after lower-casing.

- [ ] **Step 4: Run the tests and type-check**

Run: `npx jest src/lib/stellar src/lib/shopper src/app/api/shopper && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Leave uncommitted.** Every commit that stages `src/` runs the full browser gate (about 15 minutes), so Tasks 1–4 are committed once, through the gate, in Task 5.

---

### Task 2: Browser payment through Freighter

**Files:**
- Create: `src/lib/stellar/freighterPay.ts`
- Test: `src/lib/stellar/__tests__/freighterPay.test.ts`

**Interfaces:**
- Consumes: `OrderPaymentView` (with `horizonUrl`) from Task 1.
- Produces:
  - `class FreighterPayError extends Error { constructor(message: string, readonly kind: FreighterPayErrorKind) }`, `type FreighterPayErrorKind = 'not-installed' | 'cancelled' | 'wrong-network' | 'wrong-account' | 'unfunded' | 'no-trustline' | 'underfunded' | 'no-destination' | 'timeout' | 'failed'`.
  - `payWithFreighter(payment: OrderPaymentView): Promise<{ txHash: string }>`: resolves only after Horizon accepted the transaction; otherwise throws `FreighterPayError`.

Messages (exact copy, one per kind):

| kind | message |
|---|---|
| not-installed | `Freighter isn't installed. Install it, or scan the QR code with another wallet.` |
| cancelled | `You cancelled the payment in Freighter. Nothing was sent.` |
| wrong-network | `Freighter is on another network. Switch it to Testnet, then try again.` |
| wrong-account | `Freighter signed with a different account. Nothing was sent. Try again.` |
| unfunded | `Your Freighter account isn't funded on Testnet yet.` |
| no-trustline | `Your Freighter account can't hold USDC yet. Add a USDC trustline, then try again.` |
| underfunded | `Your Freighter account doesn't have enough {assetCode} for this payment and the network fee.` |
| no-destination | `The store's receiving account isn't active yet. Please contact the store.` |
| timeout | `The network didn't confirm the payment in time. Don't pay again yet: this page updates once it arrives.` |
| failed | `The payment didn't go through. Nothing was sent. Try again, or scan the QR code.` |

- [ ] **Step 1: Write the failing tests**

Mock `@stellar/freighter-api` (`isConnected`, `requestAccess`, `getNetworkDetails`, `signTransaction`) and only `Horizon.Server` of `@stellar/stellar-sdk` (`jest.requireActual` for the rest, so the transaction is really built and decodable). Use `Keypair.random()` for the shopper and the store.

- happy path XLM: `signTransaction` receives XDR that decodes (with `TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE)`) to one `payment` op to `destination`, native asset, amount `'12.5000000'` for `amount: '12.50'`, `Memo.text('SC-ABC234DEFG')`, source = the Freighter address; it is called with `{ networkPassphrase: NETWORK_PASSPHRASE, address }`; `submitTransaction` is called; resolves `{ txHash }` equal to the submitted transaction's hash hex.
- USDC: the op's asset is `new Asset('USDC', usdcIssuer)`.
- `Horizon.Server` is constructed with `payment.horizonUrl` and `{ allowHttp: true }` only when the URL starts with `http://`.
- each error kind, from: `isConnected` → `{ isConnected: false }` (not-installed); `requestAccess` or `signTransaction` → `{ error: { code: -4 } }` (cancelled); `getNetworkDetails` → another passphrase (wrong-network, and `signTransaction` not called); *Review Focus 4*: `signTransaction` → `signerAddress` ≠ the access address (wrong-account, `submitTransaction` not called); `loadAccount` rejects with `response.status 404` (unfunded); USDC order and the loaded account has no `USDC`/issuer balance line (no-trustline, before signing); submit rejects with `response.data.extras.result_codes.operations: ['op_underfunded']` (underfunded, message names the asset), `['op_no_destination']` (no-destination), `['op_no_trust']` (no-trustline); *Review Focus 5*: submit rejects with `response.status 504` (timeout); anything else (failed).
- a payment that is not `payable`, or has no `destination`, `memo` or `horizonUrl`: rejects `failed` without touching Freighter.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx jest src/lib/stellar/__tests__/freighterPay.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `payWithFreighter` in `src/lib/stellar/freighterPay.ts`**

Import `@stellar/freighter-api` and `@stellar/stellar-sdk` with `await import()` inside the function (no top-level imports of either, only `import type`). Order: validate the view → `isConnected` → `requestAccess` → `getNetworkDetails` (compare `networkPassphrase`) → `new Horizon.Server(...)` → `loadAccount(address)` → USDC trustline check on `account.balances` → `TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })` with one `Operation.payment`, `Memo.text(memo)`, `setTimeout(180)` → `signTransaction(tx.toXDR(), ...)` → signer check → `submitTransaction(TransactionBuilder.fromXDR(signedTxXdr, passphrase))` → return `{ txHash: result.hash }`. Map errors to kinds as the table and tests say; keep the `{assetCode}` substitution in the underfunded message.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/lib/stellar/__tests__/freighterPay.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Leave uncommitted** (see Task 1 Step 5).

---

### Task 3: The Pay with Freighter button

**Files:**
- Modify: `src/components/storefront/PaymentPanel.tsx`
- Test: `src/components/storefront/__tests__/PaymentPanel.test.tsx`

**Interfaces:**
- Consumes: `payWithFreighter`, `FreighterPayError` (Task 2, mocked in the test with `jest.mock('@/lib/stellar/freighterPay')`); `POST /api/shopper/orders/{number}/payment` (Task 1).
- Produces: in the unpaid, payable, not-cancelled panel, above the address list: a `Button` **Pay with Freighter** (busy text `Waiting for Freighter…`, `disabled` and `aria-busy` while busy), then the line `Or scan the QR code below with any Stellar wallet.`; an error `<p role="alert">` with the `FreighterPayError` message; after a submitted payment that the server has not yet matched, the status line reads `Payment sent. Waiting for the network to confirm it…`.

- [ ] **Step 1: Write the failing tests**

- the button shows only when the order is unpaid, payable and not cancelled (absent for PAID, CANCELLED, not payable).
- pressing it calls `payWithFreighter` with the loaded view; while pending the button reads `Waiting for Freighter…` and is disabled; *Review Focus 1*: a second click while pending does not call `payWithFreighter` again.
- on `{ txHash }` it POSTs to `/api/shopper/orders/3/payment` with method `POST`, `Content-Type: application/json`, body `{ store: 'GABC', txHash }`; a response with `paymentStatus: 'PAID'` shows `Payment received. Thank you!` and the hash without waiting for a poll.
- *Review Focus 2*: a POST response still `UNPAID` shows `Payment sent. Waiting for the network to confirm it…`, the button is gone, and the next poll returning PAID shows `Payment received. Thank you!`.
- a failing POST (500 or network error) after a successful submit shows the same "Payment sent" status, not an error, and polling continues.
- a `FreighterPayError` shows its message in `role="alert"`, the button is enabled again, and the QR code and polling are unaffected.
- *Review Focus 5*: a `timeout` error shows its message and hides the button (no second payment offered) while polling continues.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx jest src/components/storefront/__tests__/PaymentPanel.test.tsx`
Expected: FAIL on the new tests; the existing ones still pass.

- [ ] **Step 3: Implement**

State in `PaymentPanel`: `paying` (plus an `inFlight` ref), `payError: string | null`, `sent: boolean`. `sent` (set after a successful submit, or a `timeout` error) hides the button and switches the status text; it is not persisted (a reload shows the normal panel, which polling then resolves). Button styling stays the shadcn `Button` default on the existing `shopperCard`, full width below `sm`.

- [ ] **Step 4: Run the tests and lint**

Run: `npx jest src/components/storefront && npx tsc --noEmit && npm run lint; echo "lint exit $?"`
Expected: PASS; lint exit 0 (warning count must stay within `--max-warnings 3`).

- [ ] **Step 5: Leave uncommitted** (see Task 1 Step 5).

---

### Task 4: Fake Horizon and Freighter bridge for browser tests

**Files:**
- Modify: `tests/e2e/helpers/fakeHorizonServer.mjs`, `tests/e2e/helpers/fakeHorizon.ts`, `tests/e2e/helpers/wallet.ts`
- Test: `tests/e2e/stellar-fake-horizon.spec.ts` (extend)

**Interfaces:**
- Produces:
  - Fake Horizon: CORS on every response (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Headers: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`), `OPTIONS` → 204. `GET /accounts/{id}` adds `account_id`, `sequence` (starts at `"100"`, incremented on each accepted submit), `subentry_count: 0`, `thresholds`, `flags`, `signers: [{ key: id, weight: 1, type: 'ed25519_public_key' }]`, and a configurable native `balance`. `POST /transactions` (form field `tx`): decodes with `TransactionBuilder.fromXDR(tx, 'Test SDF Network ; September 2015')`, rejects a bad signature (`tx_bad_auth`), the wrong sequence (`tx_bad_seq`), an unfunded source (`tx_no_source_account`), a USDC payment without a destination trustline or source trustline (`op_no_trust`), and an amount above the source's balance (`op_underfunded`) with Horizon's 400 shape `{ extras: { result_codes: { transaction: 'tx_failed', operations: [...] } } }`; otherwise records each payment op exactly as `/__payment` would (same `record()`, with the transaction's hash and memo) and answers `{ hash, successful: true, ledger: 1 }`. `GET /transactions/{hash}` and `GET /transactions/{hash}/payments` serve those records. `/__fail` and a new `POST /__submit-timeout { address, on }` (504 for submissions from that source) apply.
  - `fakeHorizon.setAccount(request, address, { exists, usdcIssuer?, balance? })`, `fakeHorizon.submitTimeout(request, address, on)`.
  - `installWallet(page, key, opts?: { rejectFirst?: boolean; rejectSign?: boolean; networkPassphrase?: string; signWith?: Keypair })`: keeps the existing positional `rejectFirst` callers working; answers `REQUEST_NETWORK_DETAILS` with `{ networkDetails: { network: 'TESTNET', networkUrl: FAKE_HORIZON_URL, networkPassphrase, sorobanRpcUrl: '' } }`; answers `SUBMIT_TRANSACTION` by signing `transactionXdr` in Node with `signWith ?? key` and returning `{ signedTransaction, signerAddress }`, or `{ apiError: { code: -4, message: 'The user rejected this request.' } }` when `rejectSign`.

- [ ] **Step 1: Write the failing tests** in `stellar-fake-horizon.spec.ts`: a signed XLM payment posted to `/transactions` returns a hash, appears in `/accounts/{dest}/payments` and `/transactions/{hash}/payments` with its memo; a bad signature, a stale sequence, an underfunded source and a missing USDC trustline answer 400 with the codes above; `OPTIONS` answers 204 with the CORS headers.
- [ ] **Step 2: Run them to verify they fail**

Run: `npx playwright test tests/e2e/stellar-fake-horizon.spec.ts --project=desktop` (builds into `.next-e2e`; authorised as part of the gate for this task)
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement** the fake server additions (import `TransactionBuilder`, `Keypair`, `Networks` from `@stellar/stellar-sdk`; it is a dev dependency already resolvable from the repo) and the helpers.
- [ ] **Step 4: Run them to verify they pass** (same command). Expected: PASS, and `tests/e2e/wallet-ownership.spec.ts` still passes with the widened `installWallet`.
- [ ] **Step 5: Commit** together with Task 5 (test helpers alone do not change what a user sees, but the gate runs on `tests/e2e/`).

---

### Task 5: Browser tests for the Freighter payment, docs, and the gated commit

**Files:**
- Create: `tests/e2e/stellar-freighter-pay.spec.ts`
- Modify: `docs/stellar-payment.md`, `docs/superpowers/archive/specs/2026-11-17-stellar-payment-design.md` (status line: slice 2 built), `docs/git-strategy.md` (Phase 8: Freighter shortcut done)

**Interfaces:**
- Consumes: everything above; `placeShopperOrderKeepingSession`, `publishShop` (`helpers/shopper.ts`); `fakeHorizon`; `installWallet`; `TEST_USDC_ISSUER`.

- [ ] **Step 1: Write the browser tests** (each test uses a fresh shopper keypair and store, like `stellar-payment.spec.ts`; the fake must know the shopper account via `fakeHorizon.setAccount(..., { exists: true, balance: '100.0000000', usdcIssuer? })`):
  1. XLM: press **Pay with Freighter** → `Payment received. Thank you!` without a reload, the transaction line shows the hash the fake recorded; the owner's `/orders` shows the order **Paid**.
  2. USDC: same with the store and shopper holding the `TEST_USDC_ISSUER` trustline.
  3. Signature rejected: `You cancelled the payment in Freighter. Nothing was sent.` in an alert, still `Waiting for payment…`, no payment recorded; pressing again with the bridge now accepting pays the order.
  4. Unfunded shopper (`exists: false`), no USDC trustline, balance below the total, Freighter on `Public Global Stellar Network ; September 2015`: each shows its message from the Task 2 table and the order stays unpaid.
  5. *Review Focus 4*: bridge signs with a different key → `Freighter signed with a different account…`, nothing recorded.
  6. *Review Focus 5*: `fakeHorizon.submitTimeout(...)` → the timeout message, no button; after `fakeHorizon.addPayment` with the right memo the panel turns Paid by polling.
  7. *Review Focus 3*, API level: posting order A's real settling hash to order B (same shopper) leaves B unpaid; posting a random 64-hex hash leaves the order unpaid; another shopper posting to this order gets 404; a POST with a foreign `Origin` gets 403.
  8. Accessibility and layout: axe (`WCAG_TAGS`) clean on the panel with the button and with the error alert, in light and dark (use `setColorScheme` from `helpers/layout.ts`), and `noHorizontalOverflow` at the mobile project's width.
- [ ] **Step 2: Run the new spec** — `npx playwright test tests/e2e/stellar-freighter-pay.spec.ts` (both projects). Expected: PASS.
- [ ] **Step 3: Update the docs**: in `docs/stellar-payment.md` add a "Pay with Freighter" section (what the shopper sees, the POST endpoint and that the hash is only a lookup key, the error messages, how the tests stub the bridge); mark slice 2 built in the spec and in Phase 8.
- [ ] **Step 4: Full checks** — `npx tsc --noEmit && npx jest && npm run lint; echo "lint exit $?"`. Expected: all pass, lint exit 0.
- [ ] **Step 5: Commit through the gate** (the pre-commit hook runs `npm run test:ui`; never bypass it)

```bash
git add src tests/e2e docs
git commit -m "feat: pay an order with Freighter in one step"
```
Expected: hook passes (type-check, unit tests, all browser tests).

---

## Out of scope

Mainnet, other wallets' browser extensions, fee bumps or custom fees, path payments from the button (the button pays in the order's own asset), storing the shopper's address, a shared rate limiter (still outstanding; the POST costs at most two Horizon requests and only for the placing shopper's own unpaid order).
