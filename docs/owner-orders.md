# Owner orders

Implementation: `feature/owner-orders` (slice 3 of 3). Design: [shopper sign-in, cart and orders](superpowers/specs/2026-11-17-shopper-sign-in-cart-orders-design.md). Plan: [owner orders plan](superpowers/plans/2026-11-17-owner-orders.md). Orders are created by shoppers at checkout; see [shopper cart and orders](shopper-cart-and-orders.md).

## What the owner can do

- Open **Orders** from the builder toolbar. The link shows the number of **pending** orders, for example `Orders (2)`, and plain `Orders` when none are pending or while loading.
- On `/orders`, see the store's orders newest first: order number, date, status, items, total, and the shopper's name, email, phone and address as plain text. A filter narrows the list by status (All, Pending, Fulfilled, Cancelled, each with a count). At most the newest 200 orders are listed, and the page says so when more exist.
- An order with a delivery pin shows **Open in OpenStreetMap** (for directions) and **Show map**, which loads that order's map only when pressed (**Hide map** closes it), so the list never loads a map per order.
- An order the shopper paid more than once shows "Paid more than once — refund due" with a **View transaction** link per extra payment.
- **Mark fulfilled** moves a pending order to Fulfilled.
- **Cancel order** (after a confirmation) moves a pending order to Cancelled and returns its items to stock.
- Fulfilled and cancelled orders cannot be changed back.
- An order placed with a discount code shows `Subtotal`, `Discount (CODE) −amount` and then the `Total` (the discounted amount the shopper pays). **Cancelling** such an order gives the code its use back (the total uses cap and once-per-shopper), in the same transaction that returns the stock.

## Discounts

**Discounts** (after **Orders** in the builder toolbar) opens `/discounts`, owner-only like `/products`. A form creates a code: the code (4–32 letters, digits and `-`, stored upper-case, unique per store), **Percent off** (1–99) or **Fixed amount** with a currency (XLM, USDC or any currency one of your products is priced in), and optionally a minimum order, an expiry date (the code works until the end of that day in the browser's time zone), a uses limit and **Once per shopper**. Below it, **Your codes** lists them newest first with the terms, `Used n` (or `Used n of m`), Active or Inactive and **Deactivate** / **Reactivate**. Codes cannot be edited or deleted, and past orders keep the code and amount they got. A percent code with no currency works in any; a fixed code, and any code with a minimum, works only in its currency.

| Route | Purpose |
|---|---|
| `GET /api/store/discounts` | `{ discounts }` for the wallet signed in on the request |
| `POST /api/store/discounts` | creates a code → 201 `{ discount }` |
| `PATCH /api/store/discounts/{id}` | body `{ "active": boolean }` → `{ discount }` |

Like the orders routes they need a verified wallet session (401 otherwise) and, for writes, the exact app origin; another owner's code id is a 404. Responses are `private, no-store`, and `/discounts` and these routes are network-only in the service worker. The design is in [discount codes](superpowers/specs/2026-11-18-discount-codes-design.md); the table's new columns and how to apply them are in [shopper cart and orders](shopper-cart-and-orders.md#database).

## API

| Route | Purpose |
|---|---|
| `GET /api/store/orders` | `{ orders, pendingCount, truncated }` for the wallet signed in on the request |
| `PATCH /api/store/orders/{number}` | body `{ "action": "fulfill" \| "cancel" }` → `{ order }` |

Both need a verified wallet session (401 otherwise). `PATCH` also needs the exact app origin. Only `action` is read from the body; a `status` or `total` sent with it is ignored, and an unknown or missing action is a 400. An order of another store, an unknown number, and a number that is not a whole number from 1 up are all 404, so another owner learns nothing about this store's orders. A shopper's session cookie is not a wallet session.

## Status changes and stock

The change is a conditional update ("still pending"), in the same database transaction as the stock return. Of two requests racing for one order, exactly one changes a row; the other gets 409 "Only pending orders can be changed." and returns no stock. A cancel returns each item's quantity to its product; an item whose product was deleted since the order is skipped. The shopper's confirmation page shows the new status on its next load.

## Privacy and caching

Contact details are returned only by these owner routes and to the shopper who placed the order, and are shown as plain text. All responses are `private, no-store`. `/api/store/orders` is network-only in the service worker and `no-store` in `next.config.js`.

## Tests

Unit tests cover the library (list, transitions, stock, 404/409 rules), the routes, the hook, the panel, the page and the toolbar link. Browser tests for discount codes (`tests/e2e/discount-codes.spec.ts`) cover creating a code on `/discounts`, a shopper using it, the order, payment and Orders card showing the discount, once-per-shopper and cancelling, every refusal message, a capped code raced by two shoppers, other wallets, accessibility in light and dark and the toolbar link beside the open library. Browser tests (`tests/e2e/owner-orders.spec.ts`) place real orders as shoppers through the fake Google server and cover the list and contact details, fulfil, cancel with confirmation and stock, two cancels (and a fulfil and a cancel) at once, a cancelled order with a deleted product, other owners and shoppers being refused, tampered bodies, the shopper's confirmation reflecting the status, markup and long text at phone width, accessibility in light and dark, the toolbar count, the filter, the signed-out page and the service-worker cache.

## Known gaps

- Payment is read from the Stellar network (see [Stellar payment](stellar-payment.md)); other payment methods have no Paid status yet. There is no email or other notification when an order arrives.
- No search, date filter or export; the list is the newest 200.
- No reopening a cancelled or fulfilled order, and no partial fulfilment or refunds.
- Shopper personal data deletion and a shared rate limiter are still to do.
