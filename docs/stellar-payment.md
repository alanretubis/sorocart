# Stellar payment (XLM and USDC, Testnet)

Implementation: `feature/stellar-payment` (slice 1 of 2). Design: [Stellar payment design](superpowers/specs/2026-11-17-stellar-payment-design.md). Plan: [Stellar payment plan](superpowers/plans/2026-11-17-stellar-payment.md). The Pay with Freighter button is slice 2. Orders are described in [shopper cart and orders](shopper-cart-and-orders.md) and [owner orders](owner-orders.md).

## What shoppers and owners see

- **Shopper:** the order confirmation page has a **Pay with Stellar** panel: the amount and asset, the receiving address and a unique memo (each with a Copy button), a warning to include the memo exactly, a QR code for a SEP-7 link, and a "Waiting for payment…" status. The panel checks every 5 seconds for up to 15 minutes ("Still waiting? Reload this page to keep checking.") and switches to "Payment received. Thank you!" with the transaction hash when the payment is found. A cancelled, unpaid order says not to pay. An order that cannot be paid on the network says the store will arrange payment.
- **Owner:** a **Payment settings** card at the top of the Orders page sets the receiving address (default: the wallet they sign in with) and warns, as plain advice, when the account does not exist on the network yet or has no USDC trustline. Each order shows **Paid** (with the transaction hash and time), **Unpaid**, or "Payment arranged with the store." A cancelled order that is paid shows "Cancelled but paid. Refund the shopper."

## How a payment is matched

Every order priced in XLM or USDC gets a unique text memo at checkout: `SC-` plus 10 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`. Whenever someone looks at an unpaid order (the shopper's panel polls, the owner's Orders list loads), the server asks Horizon once for the receiving address's recent payments joined with their transactions and settles every unpaid order for which a payment matches **all** of:

- the transaction was successful and carries a **text** memo exactly equal to the order's (no case folding, no trimming);
- the operation is a `payment`, or a `path_payment_strict_receive` / `path_payment_strict_send` (a swap in the shopper's wallet), delivered to the receiving address;
- the asset received is the order's: the **native** asset for XLM (a credit asset coded "XLM" never matches), or code `USDC` from the issuer in `STELLAR_USDC_ISSUER` for USDC;
- the amount received is at least the order's total, compared as exact decimals (overpaying counts, underpaying does not);
- the transaction hash is not already recorded on another order (`Order.paidTxHash` is unique).

Settling is a conditional update on "still unpaid", so two checks racing record it once. A payment that arrives for an order the owner has since **cancelled** still settles it (the money arrived), and the owner sees the refund warning; refunds happen outside SoroCart. Paid status is separate from the order's Pending, Fulfilled or Cancelled status.

## Limits and failure behaviour

- At most one Horizon request per store every 5 seconds (a database claim on `Store.lastPaymentCheckAt`, so it holds across server instances), at most 20 unpaid orders and 3 pages of 200 payments per check, a 10-second timeout per request, and paging stops once payments are older than the oldest unpaid order (minus 5 minutes). This bounds Horizon use but is not a shared rate limiter.
- A slow, failing or malformed Horizon leaves orders unpaid and never raises an error to a page. Next links in a Horizon response are rebuilt on our own Horizon host, never followed elsewhere.
- Payments are Testnet-only: unless `NEXT_PUBLIC_STELLAR_NETWORK` is `testnet`, nothing is payable and no Horizon request is made.

## Configuration

| Variable | Purpose |
|---|---|
| `STELLAR_USDC_ISSUER` | The Testnet USDC issuer (a public key). Without it USDC orders are not payable. Set it from Circle's documentation; it is never taken from an order or a request. |
| `STELLAR_HORIZON_URL` | Horizon base URL (default `https://horizon-testnet.stellar.org`). A plain `http` URL is accepted only when the app itself runs on a loopback address (browser tests use a fake Horizon); a deployed site ignores it. |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Must be `testnet`. |

The receiving address must exist on the network, and for USDC must hold a USDC trustline. The payment settings card warns when it does not.

## Data

`Order` gains `paymentMemo` (unique, null for orders in other assets and for orders placed before this feature), `paymentStatus` (`UNPAID` or `PAID`), `paidAt`, `paidTxHash` (unique) and `paidAmount`. `Store` gains `paymentAddress` (null means the owner's wallet) and `lastPaymentCheckAt`. Apply them with an explicitly authorized `prisma db push` per database. The QR code is produced in the browser by the `qrcode` library (pinned), loaded only when the panel has something to show; the Stellar SDK is not loaded in the browser in this slice. In the local Docker setup the app container keeps its own `node_modules`, so install the new dependency there (`npm ci`) or rebuild the image before opening the panel.

## Testnet checks made

- A real Testnet `path_payment_strict_receive` record has `amount` equal to the amount **delivered** (and a separate `source_amount`), as the matcher assumes. No `path_payment_strict_send` record was found in the sample read, so for that type the matcher relies on Horizon's documentation that `amount` is the amount received. Matching also requires the amount to be at least the total, so a wrong reading could only under-settle.
- The joined transaction object carries `memo_type`, `memo` and `successful`.
- Still to confirm before real use: the Testnet USDC issuer address, against Circle's documentation.

## Tests

Unit tests cover the config rules, memo and asset helpers, the SEP-7 link, every matching rule, the Horizon client, settling (throttle, caps, ordering, errors), checkout memos and collision retry, the shopper payment view and route, the owner's settings and routes, the hooks and the components. Browser tests (`tests/e2e/stellar-payment.spec.ts`) use a fake Horizon (`tests/e2e/helpers/fakeHorizonServer.mjs`, port 3102, state kept per receiving address because the app's server calls it without a test cookie) and cover the owner's settings and warnings, the panel and its links, matching XLM and USDC payments (and the shopper's panel updating without a reload), all the non-matching cases, one transaction not settling two orders, a cancelled order that is then paid, Horizon failing, other shoppers, owners and signed-out callers, other asset codes and older orders, accessibility in light and dark, phone-width overflow and the service-worker cache.

## Known gaps

- No Pay with Freighter button yet (slice 2), no automatic expiry or refunds, no partial payments, and an order is noticed only when someone looks (up to a few seconds after the shopper's panel or the owner's list is open).
- Mainnet, shopper-data deletion tooling, order notifications and a shared rate limiter remain separate work.
