# Stellar payment (XLM and USDC, Testnet)

Implementation: `feature/stellar-payment` (slice 1: QR code, address and memo, settle on read) and `feature/stellar-freighter-pay` (slice 2: the Pay with Freighter button). Design: [Stellar payment design](superpowers/archive/specs/2026-11-17-stellar-payment-design.md). Plans: [slice 1](superpowers/archive/plans/2026-11-17-stellar-payment.md), [slice 2](superpowers/archive/plans/2026-11-18-stellar-freighter-pay.md). Orders are described in [shopper cart and orders](shopper-cart-and-orders.md) and [owner orders](owner-orders.md).

## What shoppers and owners see

- **Shopper:** the order page leads with a **Pay with Stellar** card (a top border in the store's colour): "Amount to pay" in large type, **Pay with Freighter**, then the SEP-7 QR code and copyable payment link for compatible Stellar Testnet wallets, the receiving address and a unique memo (each with a Copy button), a warning to include the memo exactly, and a pulsing "Watching for your payment…" status (still for reduced motion). The card checks every 5 seconds for up to 15 minutes, then shows "Still waiting?" with **Check again**, which restarts the checks. When the payment is found it shows "Payment received. Thank you!" with a **View transaction** link to stellar.expert. A cancelled, unpaid order says not to pay; a cancelled order that was paid says "This order was cancelled. Your payment was received, so contact the store about a refund." An order that cannot be paid on the network says the store will arrange payment. When Horizon confirms that the receiving wallet is inactive or lacks the order asset’s USDC trustline, checkout explains what the store must fix and lets the shopper check the wallet again.
- Owners open **Payment settings** from the Orders header to set the receiving address and view network warnings. The default address is the sign-in wallet. Order summaries show **Paid**, **Unpaid**, or "Payment arranged with the store." **View order** opens the details, including the payment transaction link and time. A paid, cancelled order shows when a refund is still due.

## How a payment is matched

The amount asked for, shown on the card and put in the SEP-7 link, and the amount a payment must reach, is the order's **total**. With a discount code that is the discounted total (for example 32.85 XLM for a 36.50 XLM cart with 10% off), never the subtotal; see [shopper cart and orders](shopper-cart-and-orders.md).

Every order priced in XLM or USDC gets a unique text memo at checkout: `SC-` plus 10 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`. Whenever someone looks at an unpaid order (the shopper's panel polls, the owner's Orders list loads), the server asks Horizon once for the receiving address's recent payments joined with their transactions and settles every unpaid order for which a payment matches **all** of:

- the transaction was successful and carries a **text** memo exactly equal to the order's (no case folding, no trimming);
- the operation is a `payment`, or a `path_payment_strict_receive` / `path_payment_strict_send` (a swap in the shopper's wallet), delivered to the receiving address;
- the asset received is the order's: the **native** asset for XLM (a credit asset coded "XLM" never matches), or code `USDC` from the issuer in `STELLAR_USDC_ISSUER` for USDC;
- the amount received is at least the order's total, compared as exact decimals (overpaying counts, underpaying does not);
- the transaction hash is not already recorded on another order (`Order.paidTxHash` is unique).

Settling is a conditional update on "still unpaid", so two checks racing record it once. A payment that arrives for an order the owner has since **cancelled** still settles it (the money arrived), and the owner sees the refund warning; refunds happen outside SoroCart. Paid status is separate from the order's Pending, Fulfilled or Cancelled status.

## Wallet picker

With the Hana or xBull browser extension installed, **Pay with wallet** opens a picker for that extension and Varial. Checkout asks for a Testnet signature and verifies that the signed envelope matches the order transaction. For Hana and xBull it also verifies the signature against the selected Stellar account and the Testnet hash. The picker uses the same payment state for all wallets. During a wallet request the button is disabled, and after submission or a submission timeout the page waits for confirmation. The QR code and manual payment details are available before payment.

## Pay with Varial (formerly Freighter)

The Stellar Development Foundation renamed the Freighter wallet **Varial** on 2026-10-29 ([announcement](https://stellar.org/blog/foundation-news/freighter-is-now-varial)); everything shown to people says Varial. The browser library is still `@stellar/freighter-api` 6.0.1 (pinned, working), and code names (`payWithFreighter`) keep the old name; moving to `@stellar/varial-sdk` is a separate change once its publication is confirmed. Design: [Varial rename and install prompt](superpowers/archive/specs/2026-11-18-varial-rename-and-install-prompt-design.md).


The unpaid card also has a **Pay with Varial** button. Pressing it, in the shopper's browser:

1. asks Freighter for access and its network, and refuses unless Freighter is on Testnet;
2. loads the shopper's account from Horizon (the URL the server returns as `horizonUrl`, so the plain-http rule above still applies) and, for USDC, checks the shopper holds a trustline to the configured issuer;
3. builds one `payment` of exactly the order's amount and asset to the receiving address with the order's text memo, has Freighter sign it for Testnet, refuses a signature from another account or a different transaction, and submits it;
4. posts the hash to `POST /api/shopper/orders/{number}/payment` (`{ store, txHash }`, exact app origin, placing shopper only, 404 otherwise, 400 for a hash that is not 64 hex characters).

The server treats the hash only as a lookup key: it reads that transaction and its payment operations from Horizon (`/transactions/{hash}` and `/transactions/{hash}/payments`) and settles **only the order named**, with exactly the matching rules above, the same conditional update, and a quick refusal when the hash is already recorded on another order. The answer is the order's payment view, so the panel shows "Payment received. Thank you!" at once. If Horizon has not indexed the transaction yet, or the report fails, the card says "Payment sent. Waiting for the network to confirm it…" and the normal polling settles it. From the moment a payment is sent (or may have been), the QR code, address and memo are hidden, so the order is not paid twice by accident.

**A second payment.** If the order turns Paid while Freighter's popup is open (say the shopper also paid by QR code), the card switches to Paid at once. If the shopper still approves in Freighter, that transaction is reported as usual; when it pays this already-paid order with another transaction (checked on Horizon with the same rules), the server records it in `Order.extraTxHashes` (at most 10; the original payment is never changed). The same happens when the report loses a race to the regular check that settled the order with another transaction. If the server's answer does not yet account for the payment just sent (Horizon slow, the per-order limit, a dropped request), the card reports it again after 6, 12 and 24 seconds. The card then warns "It looks like you paid twice. Contact the store about a refund." with a **View transaction** link, also after a reload, and the owner's list says "Paid more than once — refund due".

The Stellar SDK and the Freighter API are loaded only when the button is pressed. Each failure has a plain message. Only a definite refusal says nothing was sent; when the outcome is unknown the shopper is told not to pay again:

| Situation | Message |
|---|---|
| Varial missing | No error: the card shows "Varial isn't installed.", an **Install Varial** link to https://www.varialwallet.com/ (new tab), an **I've installed it** button that reloads the page, and "Or scan the QR code with any other Stellar wallet." |
| Access or signature declined | You cancelled the payment in Varial. Nothing was sent. |
| Varial not on Testnet | Varial is on another network. Switch it to Testnet, then try again. |
| Signed by another account, or a different transaction returned | Varial signed with a different account. Nothing was sent. Try again. |
| Shopper account not on the network | Your Varial account isn't funded on Testnet yet. |
| No USDC trustline | Your Varial account can't hold USDC yet. Add a USDC trustline, then try again. |
| Balance too low (`op_underfunded`, `tx_insufficient_balance`) | Your Varial account doesn't have enough {asset} for this payment and the network fee. |
| Receiving account missing (`op_no_destination`) | The store's receiving account isn't active yet. Please contact the store. |
| Outcome unknown after submitting (a timeout, any 5xx, a dropped connection) | The network didn't confirm the payment in time. Don't pay again yet: this page updates once it arrives. (The button is hidden; polling continues.) |
| Anything else | The payment didn't go through. Nothing was sent. Try again, or scan the QR code. |

## Limits and failure behaviour

- At most one Horizon request per store every 5 seconds (a database claim on `Store.lastPaymentCheckAt`, so it holds across server instances), at most 20 unpaid orders and 3 pages of 200 payments per check, a 10-second timeout per request, and paging stops once payments are older than the oldest unpaid order (minus 5 minutes). This bounds Horizon use but is not a shared rate limiter.
- A slow, failing or malformed Horizon leaves orders unpaid and never raises an error to a page. Next links in a Horizon response are rebuilt on our own Horizon host, never followed elsewhere.
- Payments are Testnet-only: unless `NEXT_PUBLIC_STELLAR_NETWORK` is `testnet`, nothing is payable and no Horizon request is made.

## Approximate prices

Products, the cart, checkout and the payment panel show roughly what an XLM or USDC amount is worth, such as "About $4.20". The asset amount is always what the shopper pays; the approximate amount is never used for an order.

`GET /api/rates` reads the [Reflector](https://reflector.network/docs) price contracts on Testnet by simulation, so it needs no account or key (`src/lib/stellar/reflector.ts`). Rates are kept for five minutes, and a price more than an hour old is ignored. A shopper whose browser language names a region with a Reflector rate (the euro area, the UK, Switzerland, Canada, Mexico, Argentina, Brazil, Thailand) sees that currency, and everyone else sees US dollars. Nothing is shown when rates cannot be read, or with `APPROXIMATE_PRICES=off`.

## Configuration

| Variable | Purpose |
|---|---|
| `STELLAR_USDC_ISSUER` | The Testnet USDC issuer (a public key). Without it USDC orders are not payable. Set it from Circle's documentation; it is never taken from an order or a request. |
| `STELLAR_HORIZON_URL` | Horizon base URL (default `https://horizon-testnet.stellar.org`). A plain `http` URL is accepted only when the app itself runs on a loopback address (browser tests use a fake Horizon); a deployed site ignores it. |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Must be `testnet`. |

The receiving address must exist on the network, and for USDC must hold a USDC trustline. The payment settings card warns when it does not.

## Data

`Order` gains `extraTxHashes` (a text array, empty by default) for second payments, and `paymentMemo` (unique, null for orders in other assets and for orders placed before this feature), `paymentStatus` (`UNPAID` or `PAID`), `paidAt`, `paidTxHash` (unique) and `paidAmount`. `Store` gains `paymentAddress` (null means the owner's wallet) and `lastPaymentCheckAt`. Apply them with an explicitly authorized `prisma db push` per database. The QR code is produced in the browser by the `qrcode` library (pinned), loaded only when the panel has something to show; the Stellar SDK and Freighter API load in the browser only when Pay with Freighter is pressed. In the local Docker setup the app container keeps its own `node_modules`, so install the new dependency there (`npm ci`) or rebuild the image before opening the panel.

## Testnet checks made

- A real Testnet `path_payment_strict_receive` record has `amount` equal to the amount **delivered** (and a separate `source_amount`), as the matcher assumes. No `path_payment_strict_send` record was found in the sample read, so for that type the matcher relies on Horizon's documentation that `amount` is the amount received. Matching also requires the amount to be at least the total, so a wrong reading could only under-settle.
- The joined transaction object carries `memo_type`, `memo` and `successful`.
- The Testnet USDC issuer is `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, checked against [Circle's documentation](https://developers.circle.com/stablecoins/usdc-contract-addresses) on 2026-12-03. A real USDC purchase and refunds passed with it ([results](superpowers/plans/2026-11-23-issue-refund-record.md#testnet-results-2026-12-03-pass)).
- On 2026-12-08, the browser demo first withheld payment for a merchant without the Circle Testnet USDC trustline. After the merchant added it and the shopper rechecked receiving readiness, the shopper paid 1.25 USDC. Both order views showed Paid. The run used a local production build, test shopper sign-in and wallet bridge, and live Testnet Friendbot and Horizon. The successful retry used temporary Docker host mappings for those Stellar endpoints after a local DNS failure. [Testnet transaction](https://stellar.expert/explorer/testnet/tx/52d66c923f22223b58578584987c6d259f6f797e39897e16c8e4a3649b10e457)
- On 2026-12-09, the same recovery flow passed on the Next.js 16 candidate. The checkout withheld payment until a merchant with an active Testnet account added the configured USDC trustline. Rechecking enabled payment. The shopper paid 1.25 USDC, and the same order showed Paid for both the shopper and the merchant. [Testnet transaction](https://stellar.expert/explorer/testnet/tx/ce0b0fae8bd4f52d896f8dbaf5c31750fbe374c4cb9a9186d30dc9bcf8b9411b)

## Tests

Unit tests cover the config rules, memo and asset helpers, the SEP-7 link, every matching rule, the Horizon client, settling (throttle, caps, ordering, errors), checkout memos and collision retry, the shopper payment view and route, the owner's settings and routes, the hooks and the components. Browser tests (`tests/e2e/stellar-payment.spec.ts`) use a fake Horizon (`tests/e2e/helpers/fakeHorizonServer.mjs`, port 3102, state kept per receiving address because the app's server calls it without a test cookie) and cover the owner's settings and warnings, the panel and its links, matching XLM and USDC payments (and the shopper's panel updating without a reload), all the non-matching cases, one transaction not settling two orders, a cancelled order that is then paid, Horizon failing, other shoppers, owners and signed-out callers, other asset codes and older orders, accessibility in light and dark, phone-width overflow and the service-worker cache.

The receiving-wallet cases exercise recovery after XLM account activation and after replacing a wrong-issuer USDC trustline with one for the configured issuer. Both projects verify that the payment controls return on recheck. The USDC case also verifies the restored SEP-7 amount, destination, memo, and issuer.

Pay with Freighter adds unit tests for the transaction lookup, the one-order settle, the POST route, the browser payment (every error kind, on real built transactions) and the button's states, and browser tests (`tests/e2e/stellar-freighter-pay.spec.ts`) that run the real app code against the fake Horizon, which now accepts signed transactions (`POST /transactions`, checking signature, sequence, trustlines, balance and destination like Horizon), serves them by hash, and answers browsers with CORS. Only the Varial, Hana and xBull extension interfaces are stubbed (`tests/e2e/helpers/wallet.ts`); the shopper's key stays in Node. They cover XLM and USDC payments turning Paid at once and for the owner, a declined signature then a retry, an unfunded wallet, no trustline, too little balance, the wrong network, a switched account, a submission timeout settled later by polling, a hash reported for the wrong order, a made-up hash, another shopper and a foreign origin, and accessibility and overflow with the button and with an error.

## Refund verification

Refund recording uses a separate, fail-closed Testnet evidence reader. It checks the Horizon network identity, successful transaction, complete bounded operation set, exact order memo, original sender/recipient, asset and issuer, exact refund amount, and ledger/operation ordering. Original transfer addresses come from historical ledger evidence, not the store's current payment settings. Verification does not sign or submit a transaction.

The initial supported refund is a single plain payment back from the original recipient to the original sender in the same asset. Original path payments, muxed accounts, ambiguous transfers and incomplete evidence are refused. Refund transaction hashes and operation IDs are unique. Database transactions lock the shared transaction hash before the order row, recheck the cumulative refund cap and prevent incoming payments and refund records from claiming the same hash. Horizon reads occur outside these locks.

See [refund recording](owner-orders.md#verified-refund-records) for owner instructions, privacy and rollout gates. Partial/full refund records are separate from the original `PAID` state and fulfilment status. Returning a duplicate payment never implies the purchase payment was refunded.

## Known gaps

- No automatic expiry or refunds, no partial payments, and an order is noticed only when someone looks (up to a few seconds after the shopper's panel or the owner's list is open).
- Mainnet, shopper-data deletion tooling, order notifications and a shared rate limiter remain separate work. The Pay with Freighter report costs at most two Horizon requests, only for the placing shopper's own unpaid order, and at most once per order every 5 seconds (an in-memory limit per server instance; a throttled report changes nothing and polling still settles the order).
- Pay with Freighter is desktop Freighter only; phone wallets use the QR code.
- A second payment is recorded only when it is reported through Pay with Freighter. A payment sent by scanning the QR code is never recorded as a second payment, because settling looks only for payments of unpaid orders: neither one sent after the order is Paid, nor one sent just before a Freighter payment that happens to settle the order first.
- After a reload, Pay with Freighter is offered again even if a timed-out payment may still land (that needs server state).

The Hana and xBull cases check that an envelope signed for a different network is refused, then pays successfully with a Testnet signature. The xBull case also covers cancellation and a change of signing account.
