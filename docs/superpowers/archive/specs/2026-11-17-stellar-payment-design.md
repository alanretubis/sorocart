# Stellar payment (XLM and USDC): design

Status: approved and built. Slice 1 (`feature/stellar-payment`) is merged; slice 2 (`feature/stellar-freighter-pay`, Pay with Freighter) is built, in review. Roadmap home: Phase 8 in [git-strategy.md](../../../git-strategy.md) ("Stellar payment design"). Builds on [shopper cart and orders](../../../shopper-cart-and-orders.md) and [owner orders](../../../owner-orders.md). Later payment methods (manual GCash/Maya/PayPal QR, a gateway, an on-ramp) are separate designs that reuse the payment status defined here.

## Intent

A shopper who has placed an order can pay it in XLM or USDC on the Stellar Testnet, from Freighter or by scanning a QR code with any compatible wallet. The order becomes **Paid** by itself once the payment is on the network, and the owner sees that on the Orders page. The store never holds funds: payment goes straight to the owner's address. Fiat-priced goods are paid in USDC (a fiat-pegged asset); XLM-priced goods in XLM.

## Decisions the owner made

- Assets for the first release: **XLM and USDC**.
- Detection: **check on read, plus the Freighter shortcut** (approach A with C). No background worker.

## Goals

- The owner sets a receiving address in a payment settings section (default: their sign-in wallet) and sees whether it can receive USDC.
- A shopper's confirmation page shows a payment panel: amount, asset, receiving address, a unique memo, a SEP-7 QR code, and (slice 2) a **Pay with Freighter** button. It updates to "Paid" without a manual refresh.
- The server marks an order paid only after finding a successful on-network payment to the receiving address, in the right asset, for at least the total, carrying the order's memo.
- One transaction can settle at most one order. Underpayment is not accepted. Overpayment counts as paid.
- The owner sees a Paid badge on each order and is warned when a paid order was cancelled.

## Non-goals

- Fiat-to-crypto price conversion. An order is paid in the asset it is priced in. A product priced in any other asset code is "arranged with the store", as today.
- Automatic expiry or cancellation of unpaid orders, automatic refunds, and partial payments.
- Mainnet, Soroban escrow (Phase 3), card or bank payments, and other assets.
- A background watcher or webhooks.

## Anti-goals

- Never mark an order paid on a shopper's say-so: a submitted transaction hash is only a lookup key, and everything is verified against Horizon.
- Never hold, move or sign for anyone's funds. No keys, seeds or secret values are stored or committed.
- Never show one shopper's payment details to another, and never leak other owners' orders.
- No test-only payment bypass in production code.

## Constraints

- Testnet only (`NEXT_PUBLIC_STELLAR_NETWORK=testnet`), consistent with wallet sign-in; other values refuse payments.
- USDC is identified by code **and issuer**. The issuer comes from configuration (`STELLAR_USDC_ISSUER`, server only), never from an order or request. The Testnet issuer address is to be confirmed against Circle's documentation before building.
- XLM is the native asset and needs no issuer.
- Keep the offline cache minimal: payment endpoints and pages are network-only; the Stellar SDK and the QR encoder load only when a shopper opens the payment panel (dynamic import).
- Builds, schema pushes to shared databases, new dependencies, merges and pushes need the owner's specific authorization.

## Approaches considered

- **A. Check on read (chosen).** When someone looks at an unpaid order, the server asks Horizon for recent payments to the store's address and settles matches. No background process. An order is noticed only when someone looks, so the owner's Orders list also settles the unpaid orders it shows.
- **B. Background watcher.** Real-time, but needs a deployed long-running worker the project does not have.
- **C. Shopper reports the transaction hash.** Instant for Freighter, but a phone wallet scanning a QR never reports a hash. Kept as a shortcut feeding the same verifier.

## Design

### Slices

1. `feature/stellar-payment`: data model, owner payment settings, the verifier and settle-on-read, the shopper payment panel with the SEP-7 QR code and live status, the Paid badge for owners. Tested against a fake Horizon.
2. `feature/stellar-freighter-pay`: the **Pay with Freighter** button (build, sign, submit, report the hash). Depends on slice 1.

### Data model

- `Store.paymentAddress String?`: the receiving address; null means the owner's sign-in wallet (`User.publicKey`).
- `Order`: `paymentMemo String? @unique` (set at checkout when the order's asset is XLM or USDC), `paymentStatus` enum `UNPAID | PAID` (default `UNPAID`), `paidAt DateTime?`, `paidTxHash String? @unique`, `paidAmount Decimal? @db.Decimal(20,7)`. Existing orders have no memo and stay unpaid and not payable.
- Memo: Stellar text memos hold at most 28 bytes. Format `SC-` plus 10 random characters from an unambiguous alphabet (about 50 bits), unique per order.

### Owner payment settings

- `GET /api/store/payment-settings` → `{ address, isDefault, warnings }`; `PATCH` with `{ address }` (a valid Ed25519 public key, `G…`, 56 characters; empty or null resets to the default). Owner-only like the other store writes.
- `warnings` come from asking Horizon about the address and are advisory only (a Horizon failure never blocks saving): the account does not exist yet, or it has no USDC trustline for the configured issuer.
- UI: a "Payment settings" card at the top of the Orders page with the address field, the default shown, and the warnings in plain text.

### The verifier (`settleOrders`)

For a store, takes its unpaid orders that have a memo (at most 20, newest first), asks Horizon once for the receiving address's recent payments joined with their transactions (`GET /accounts/{address}/payments?order=desc&limit=200&include_failed=false&join=transactions`), and walks back through at most 3 pages, stopping once payments are older than the oldest unpaid order's creation time (minus a small margin). A payment settles an order when all of these hold:

- its transaction was successful and carries a text memo equal to the order's `paymentMemo`;
- the operation is a `payment` (or a `path_payment_strict_receive`/`path_payment_strict_send` whose destination is the address), so a swap in the shopper's wallet counts when what arrives is right;
- the asset received is the order's asset (native for XLM; code and configured issuer for USDC);
- the amount received is at least the order's total;
- the transaction hash is not already recorded on another order.

Settlement is a conditional update (`paymentStatus = UNPAID`) setting `PAID`, `paidAt` (the transaction's time), `paidTxHash` and `paidAmount`, so two checks racing record it once. A payment that matches an order the owner has since **cancelled** still settles it (the money arrived); the owner sees "Cancelled, paid" and refunds outside SoroCart. Checks are throttled per store (at most one Horizon request every 5 seconds; a throttled call returns current stored status). Horizon being slow or down leaves orders unpaid and never errors the page.

`verifyTransaction(hash)`, used by the Freighter shortcut, asks Horizon for that transaction's payments (`GET /transactions/{hash}/payments`) and applies the same matching to the order named in the request; a hash that does not match the order's memo, asset and amount changes nothing.

### Shopper side

- `GET /api/shopper/orders/{number}/payment?store=` (the placing shopper only; 404 otherwise) returns `{ payable, paymentStatus, assetCode, amount, destination, memo, network, networkPassphrase, usdcIssuer?, paidAt?, txHash?, uri }` and runs a throttled settle for that order. `uri` is the SEP-7 link: `web+stellar:pay?destination=…&amount=…&memo=SC-…&memo_type=MEMO_TEXT&network_passphrase=…` plus `asset_code` and `asset_issuer` for USDC.
- The confirmation page shows a payment panel while unpaid: the amount and asset, the address (with a copy button), the memo (with a copy button, and a warning that the memo must be included or the payment cannot be matched), the QR code for the `uri`, and a "waiting for payment" status that polls every 5 seconds for up to 15 minutes and then stops (a reload resumes). When paid it shows "Paid" with the transaction hash. If the order is not payable (another asset, or no memo) the panel says the store will arrange payment.
- The QR code is rendered in the browser from the `uri` by a small encoder loaded on demand. This needs one new dependency (a QR encoder such as `qrcode`), which the owner must approve and which should be pinned to an exact version.
- Slice 2: the **Pay with Freighter** button asks Freighter for the shopper's address, builds a payment transaction (loading the shopper's account from Horizon), has Freighter sign it for Testnet, submits it, and posts the hash to `POST /api/shopper/orders/{number}/payment` (`{ txHash }`), which verifies it. Errors (no extension, rejected signature, unfunded account, missing USDC trustline, insufficient balance) show plain messages. The Stellar SDK is loaded only when the button is used.

### Owner side

- Orders list: each order shows **Paid** or **Unpaid** (text, not colour alone) and, when paid, the transaction hash and time. A cancelled-and-paid order shows "Cancelled but paid. Refund the shopper." Loading the list runs the throttled settle for the store first, so owners see payments without anyone opening a payment page.
- The toolbar's pending count is unchanged (it counts order status, not payment).
- Mark fulfilled and Cancel work as before whether or not an order is paid.

### Privacy and caching

- Payment details (memo, address, amounts) are returned only to the placing shopper and the store's owner. All new routes use `apiRoute` (`private, no-store`), are network-only in the service worker, and need the exact app origin for POST/PATCH.
- Nothing stores or logs a shopper's wallet keys; the shopper's address is not recorded unless it is in the transaction on the public network.

### Testing

- Unit tests for memo generation, the matching rules (each condition above, overpay, underpay, wrong asset, wrong issuer, wrong memo, failed transaction, path payments, reused hash), the throttle, the settings validation and the SEP-7 URI builder.
- A **fake Horizon** server for browser tests (like the fake Google), started by `playwright.config.ts` and reached through environment-configured URLs that are honoured only on a loopback app origin. The tests add payments to it through a control endpoint.
- Browser tests: owner sets and resets the address and sees warnings; an order shows the payment panel with the correct URI and QR; a matching payment (XLM and USDC) marks it paid for the shopper and the owner; underpay, wrong memo and wrong issuer do not; a transaction cannot settle two orders; a cancelled order that is then paid shows the refund warning; Horizon down leaves things unpaid without errors; another shopper or owner cannot read payment details; accessibility in light and dark and no overflow at phone width; the new routes are never served from a service-worker cache. Slice 2 adds the Freighter button against a stubbed extension bridge (the same approach as the existing wallet tests; the extension itself cannot run in Playwright).

## Risks and checks before building

- Confirm the Testnet USDC issuer address, and how Horizon reports `amount` for path payments (it should be the amount received), by sending a test transaction on Testnet before the matching code is written.
- Whether the Varial wallet supports SEP-7 is unverified; the design does not depend on it.
- A shopper must hold the asset and, for USDC, a trustline; the panel should say so.
- The per-store throttle and the 20-order cap bound Horizon use but do not replace a shared rate limiter, which is still outstanding.
- Mainnet, personal-data deletion and notification emails remain separate work.

## Left to the builder

Table and column names beyond those above, the exact memo alphabet, polling and throttle constants within the stated bounds, wording of messages, the QR size and layout, and the choice of QR encoder (subject to approval).
