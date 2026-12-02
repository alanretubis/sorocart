# Shopper order history ("My orders") — design

Status: built (2026-11-18).

## Intent

A signed-in shopper can **track their orders** and **find a past order to pay it**. Today an order is reachable only
through its own address, given once after checkout; nothing in the store links back to it.

## Goals

- A "My orders" page listing the shopper's orders in this store, every status, newest first.
- Each order says plainly where it is, and an unpaid order offers **Pay now**.
- Reachable from anywhere in the store through the shopper's header controls.

## Non-goals

- Orders across stores (shopper accounts are per store by design).
- A separate payments/transactions ledger, receipts, export, search or date filters.
- Changing the order page or the payment card (Pay now opens the existing order page).

## Anti-goals

- Showing any order that is not the signed-in shopper's own, in this store.
- An order list served from the offline cache or a shared cache.

## Approach (chosen by the owner)

A page in the store, `/store/{publicKey}/orders`, framed in the store's theme like Cart and Checkout. Rejected: a
pop-out drawer from the header (cramped on a phone, no address of its own) and a list under each order page (only
found by someone who already has an order open).

## What it shows

```
My orders                                  [All] [To pay (1)] [In progress] [Completed] [Cancelled]
┌──────────────────────────────────────────────────────────────────────────┐
│ Order #12 · 18 Nov 2026          To pay                     36.50 XLM   │
│ 2 × Mango jam, 1 × Bread                                  [ Pay now ]   │
├──────────────────────────────────────────────────────────────────────────┤
│ Order #9 · 10 Nov 2026           Paid, being prepared       12.00 XLM   │
│ 1 × Mug                                                   View order ›  │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Per order:** number, date (shopper's locale), a short item summary (first two lines, then "and N more"), total
  with asset, a status label, and an action: **Pay now** for an order to pay, otherwise **View order**. Both open
  `/store/{publicKey}/order/{number}`.
- **Status labels** (from the order status and the payment status, matching the order page's progress bar):

  | Order | Payment | Label | Filter |
  |---|---|---|---|
  | Pending | unpaid, payable online | To pay | To pay |
  | Pending | unpaid, not payable online | Payment arranged by store | In progress |
  | Pending | paid | Paid, being prepared | In progress |
  | Fulfilled | any | Fulfilled | Completed |
  | Cancelled | unpaid | Cancelled | Cancelled |
  | Cancelled | paid | Cancelled — refund due | Cancelled |

  An order with a second payment also shows "Paid twice — contact the store".
- **Filters:** All (default), To pay, In progress, Completed, Cancelled, each with its count; an empty filter says so.
- **Empty states:** "You haven't placed any orders here yet." with a link back to the store. Signed out: "Sign in to
  see your orders." with the Google button (as checkout does).
- **Header link:** "My orders" in the shopper's header group (signed in only), beside Cart.

## How

- `GET /api/shopper/orders?store={publicKey}` returns `{ orders, truncated }` for the signed-in shopper's account in
  that store only (401 signed out or another store's session, same rules as the order routes). Newest first, at most
  the newest **100** (the page says "Showing your newest 100 orders." when there are more).
- Before reading, it records payments that have arrived (the existing throttled settle-on-read for the store), so a
  just-paid order does not still say "To pay". A settle failure still returns the list.
- `private, no-store`; the page and the API are network-only in the service worker and `no-store` in
  `next.config.js`, like the other shopper routes.
- `orders` joins the reserved page addresses (`preview`, `cart`, `checkout`, `order`), so no store page can take
  it (my call: the same rule as the other shopper pages; a stored page already named `orders` fails validation
  until renamed, exactly as for those).
- No database change.

## Left to the builder

Exact styling (cards in the store theme, as the order page), the per-order summary component, and test structure.
Tests: unit (status mapping, filters, list API access rules and limit, the page states) and browser (a shopper with
pending, paid, fulfilled and cancelled orders sees each labelled and filtered; Pay now opens the order with its
payment card; another shopper and a signed-out visitor see nothing; axe in light and dark; phone-width overflow;
service-worker cache).
