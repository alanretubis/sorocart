# Owner orders

Implementation: `feature/owner-orders` (slice 3 of 3). Design: [shopper sign-in, cart and orders](superpowers/archive/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [owner orders plan](superpowers/archive/plans/2026-11-17-owner-orders.md). Orders are created by shoppers at checkout; see [shopper cart and orders](shopper-cart-and-orders.md).

## What the owner can do

- Open **Orders** from the builder toolbar. The link shows the number of **pending** orders, for example `Orders (2)`, and plain `Orders` when none are pending or while loading.
- On `/orders`, scan order numbers, dates, statuses, totals and refund or issue notices, newest first. Select **View order** for the items, contact details, transactions and actions. Opening another order closes the current details. The status filters show counts, and the page reports when the list is limited to the newest 200 orders. The receiving address and network warnings are under **Payment settings** in the header.
- An order with a delivery pin shows **Open in OpenStreetMap** (for directions) and **Show map**, which loads that order's map only when pressed (**Hide map** closes it), so the list never loads a map per order.
- An order the shopper paid more than once shows "Paid more than once — refund due" with a **View transaction** link per extra payment.
- **Mark fulfilled** moves a pending order to Fulfilled.
- **Cancel order** (after a confirmation) moves a pending order to Cancelled and returns its items to stock. It never returns money: for a paid order the confirmation says how much is still owed to the shopper and to record the refund afterwards.
- Fulfilled and cancelled orders cannot be changed back.
- Answer shoppers' problems with their orders: see [Order issues](#order-issues).
- An order placed with a discount code shows `Subtotal`, `Discount (CODE) −amount` and then the `Total` (the discounted amount the shopper pays). **Cancelling** such an order gives the code its use back (the total uses cap and once-per-shopper), in the same transaction that returns the stock.

## Discounts

**Discounts** (after **Orders** in the builder toolbar) opens `/discounts`, owner-only like `/products`. A form creates a code: the code (4–32 letters, digits and `-`, stored upper-case, unique per store), **Percent off** (1–99) or **Fixed amount** with a currency (XLM, USDC or any currency one of your products is priced in), and optionally a minimum order, an expiry date (the code works until the end of that day in the browser's time zone), a uses limit and **Once per shopper**. Below it, **Your codes** lists them newest first with the terms, `Used n` (or `Used n of m`), Active or Inactive and **Deactivate** / **Reactivate**. Codes cannot be edited or deleted, and past orders keep the code and amount they got. A percent code with no currency works in any; a fixed code, and any code with a minimum, works only in its currency.

| Route | Purpose |
|---|---|
| `GET /api/store/discounts` | `{ discounts }` for the wallet signed in on the request |
| `POST /api/store/discounts` | creates a code → 201 `{ discount }` |
| `PATCH /api/store/discounts/{id}` | body `{ "active": boolean }` → `{ discount }` |

Like the orders routes they need a verified wallet session (401 otherwise) and, for writes, the exact app origin; another owner's code id is a 404. Responses are `private, no-store`, and `/discounts` and these routes are network-only in the service worker. The design is in [discount codes](superpowers/archive/specs/2026-11-18-discount-codes-design.md); the table's new columns and how to apply them are in [shopper cart and orders](shopper-cart-and-orders.md#database).

## Order issues

A signed-in shopper can raise a problem on their own order (see [shopper cart and orders](shopper-cart-and-orders.md#order-issues) for the shopper's side and the rules). Design: [order issues](superpowers/specs/2026-11-19-order-issues-design.md).

- The builder toolbar shows **Issues (n)** after Orders when n issues (Open or Marked resolved) have something the owner has not read; it links to `/orders?filter=issues` and is hidden when n is 0.
- `/orders` gains an **Issues (k)** filter: orders whose issue is Open or Marked resolved. It is read from the issues themselves, so an order with a live issue is listed even when it is older than the newest 200.
- An order with an issue has an **Issue** section on its card: the reason and status (for example "Didn't arrive · Open"), **New message** when the shopper has written or acted since the owner last looked, and **Show conversation** / **Hide conversation**. Showing it marks it read and lists the conversation (the shopper under the name given at checkout, the owner as "You"), with a **Message** box and **Reply**; while it is Open, **Mark resolved** opens a small form: **Outcome** (Refunded, Replaced or re-sent, Explained, no change, Other), a required **Message** and **Mark resolved**. Then the card says "Waiting for the shopper to confirm." Older issues on the order are under **Earlier issue: …**. While open, the conversation is checked again every 30 seconds while the page is visible.
- The owner cannot close an issue without proposing, and an issue never changes the order itself: fulfil, cancel and refunds stay separate. The owner can write at any time until the issue is closed and is not rate limited. "Refunded" is only a label; recording a refund is `feature/issue-refund-record`.

| Route | Purpose |
|---|---|
| `GET /api/store/orders/{number}/issue` | the order's issues, newest first; marks them read and saves a due auto-close (`?poll=1` still marks them read but does not save the auto-close) |
| `POST /api/store/orders/{number}/issue/messages` | `{ body }` |
| `POST /api/store/orders/{number}/issue/propose` | `{ outcome, body }`, only while Open (else 409) |
| `GET /api/store/issues` | `{ unread, open }` for the toolbar |

They need the owner's wallet session and, for writes, the exact app origin; another store's order is a 404, and another owner's count is 0. `GET /api/store/orders` now also returns each order's newest `issue` (`{ status, closeReason, reason, unread }` or null), `issueCount` and `unreadIssueCount`. All are `private, no-store` and network-only in the service worker. The schema change and how to apply it are in [shopper cart and orders](shopper-cart-and-orders.md#database).

## API

| Route | Purpose |
|---|---|
| `GET /api/store/orders` | `{ orders, pendingCount, truncated }` for the wallet signed in on the request |
| `PATCH /api/store/orders/{number}` | body `{ "action": "fulfill" \| "cancel" }` → `{ order }` |

Both need a verified wallet session (401 otherwise). `PATCH` also needs the exact app origin. Only `action` is read from the body; a `status` or `total` sent with it is ignored, and an unknown or missing action is a 400. An order of another store, an unknown number, and a number that is not a whole number from 1 up are all 404, so another owner learns nothing about this store's orders. A shopper's session cookie is not a wallet session.

## Status changes and stock

The change is a conditional update ("still pending"), in the same database transaction as the stock return. Of two requests racing for one order, exactly one changes a row; the other gets 409 "Only pending orders can be changed." and returns no stock. A cancel returns each item's quantity to its product; an item whose product was deleted since the order is skipped. The shopper's confirmation page shows the new status on its next load.

## Verified refund records

The `feature/issue-refund-record` branch adds a **Refund records** section to paid orders. Select the purchase payment or a recorded duplicate, then **Prepare refund details** to verify the original transfer on Stellar Testnet. Enter the refund amount first: it is checked against the remaining balance before **Continue to wallet checklist** shows where to send it. The checklist shows the amount and network, the sending account, original sending wallet to return to, asset/issuer, exact order memo and remaining balance. Confirm the shopper controls the original sending wallet; a pooled exchange address is not automatically safe to return funds to.

The merchant sends the transfer independently in their wallet. SoroCart neither signs nor sends it. Paste the transaction hash, then **Verify and record refund**. A mismatch names the detail that differs. What was typed is kept per payment until it is recorded or the page is reloaded. A refund that was already sent is entered the same way, without sending again. If the session expires, **Verify wallet** appears beside the error and the owner carries on with what they typed. A fully refunded payment is no longer offered; when none is left, the form is replaced by "Fully refunded. There is nothing left to return." Only a successful matching on-chain transfer creates a verified record. Partial refunds accumulate against that particular incoming payment; returning a duplicate does not refund the purchase payment. An exact retry returns the existing record. If verification is unavailable, check the existing transaction before sending again.

Records can be added after an issue closes and do not change fulfilment, stock, discount uses or issue status. A store-selected `Refunded` outcome now reads **Refund reported by store**; conversation claims are distinguished from verified transactions. The first version supports plain Testnet XLM/configured-USDC transfers between original classic accounts, with the exact order memo. Path payments, muxed accounts, alternate recipients, refunds without the memo and non-Stellar methods require handling outside automated verification.

Routes (all owner-session scoped; POST additionally requires the exact app origin):

| Route | Purpose |
| --- | --- |
| `GET /api/store/orders/{number}/refunds` | Stored records and per-payment balances, without Horizon requests |
| `POST /api/store/orders/{number}/refunds/prepare` | `{ originalPaymentTxHash }`: verify original evidence and show return instructions |
| `POST /api/store/orders/{number}/refunds` | `{ originalPaymentTxHash, amount, txHash }`: verify and record an independently sent transfer |

Amount is a decimal string with up to seven fractional digits. New records return 201, identical retries 200, conflicts 409, unsupported/non-matching transfers 422 and unavailable evidence 503. Checks share the existing five-second per-store database throttle: a check waits up to six seconds for a free slot, so shoppers' polling order pages do not refuse it, and then answers 429 with `Retry-After: 5`. Responses, including errors, are private/no-store. Existing `/api/store/orders/*` network-only rules cover the new routes and their normalized forms.

The additive `OrderRefund` table retains immutable ledger evidence and restricts deletion through its order relation. Apply its schema only to specifically approved targets; no deployment or production schema change follows from implementation approval. See the [approved plan and execution gates](superpowers/plans/2026-11-23-issue-refund-record.md).

## Privacy and caching

Contact details are returned only by these owner routes and to the shopper who placed the order, and are shown as plain text. All responses are `private, no-store`. `/api/store/orders` is network-only in the service worker and `no-store` in `next.config.mjs`.

## Tests

Unit tests cover the library (list, transitions, stock, 404/409 rules), the routes, the hook, the panel, the page and the toolbar link. Browser tests for discount codes (`tests/e2e/discount-codes.spec.ts`) cover creating a code on `/discounts`, a shopper using it, the order, payment and Orders card showing the discount, once-per-shopper and cancelling, every refusal message, a capped code raced by two shoppers, other wallets, accessibility in light and dark and the toolbar link beside the open library. Browser tests (`tests/e2e/owner-orders.spec.ts`) place real orders as shoppers through the fake Google server and cover the list and contact details, fulfil, cancel with confirmation and stock, two cancels (and a fulfil and a cancel) at once, a cancelled order with a deleted product, other owners and shoppers being refused, tampered bodies, the shopper's confirmation reflecting the status, markup and long text at phone width, accessibility in light and dark, the toolbar count, the filter, the signed-out page and the service-worker cache.

Browser tests for order issues (`tests/e2e/order-issues.spec.ts`, plus a case in `shopper-caching.spec.ts`) cover the full loop through the UI (a shopper reports a problem, the toolbar's Issues count and the New message marker, a reply and Mark resolved, My orders and the header's new-reply mark, That fixed it, Resolved on both sides), a message while Marked resolved keeping the proposal, Not fixed, Withdraw with its confirmation and an earlier issue, the 7-day auto-close (computed by polls, saved by a view), the 15-day window, another shopper and another owner getting 404 and seeing nothing, two opens at once (one 201, one 409), markup and a 1,000-character word as text at 375px, accessibility in light and dark (order page with an open and a proposed issue, and the Issues list) and the service-worker cache.

## Known gaps

- Payment is read from the Stellar network (see [Stellar payment](stellar-payment.md)); other payment methods have no Paid status yet. There is no email or other notification when an order arrives.
- No search, date filter or export; the list is the newest 200.
- No reopening a cancelled or fulfilled order, no partial fulfilment, and no in-app sending of refunds. Verified records of independently sent refunds are implemented; Testnet acceptance passed on 2026-12-03.
- Issues have no email or push notifications; each side sees updates when it next looks (or within 30 seconds on an open page). The Contact block's messages are still only a count on the Dashboard.
- Shopper personal data deletion and a shared rate limiter are still to do.
