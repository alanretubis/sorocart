# Discount codes — design

Status: draft, awaiting approval (2026-11-18).

## Intent

A store owner creates discount codes; a signed-in shopper enters one at checkout and pays less. Phase 8
(`feature/discount-codes` in `docs/git-strategy.md`), built on the server cart and checkout.

## Decisions (owner, 2026-11-18)

- **Kinds:** percent off, and a fixed amount off. A fixed amount is in one asset and applies only to carts priced in it.
- **Limits an owner can set:** an expiry date, a total uses cap, once per shopper, a minimum order total.
- **Where the shopper enters it:** at checkout, in the order summary.
- **Where the owner manages codes:** a new owner page, `/discounts`, linked from the builder toolbar.

## Rules (my calls, flagged for review)

- **Code text:** 4–32 characters, letters, digits and `-`; case-insensitive (stored upper-case); unique per store.
- **Percent:** a whole number 1–99. 100% is not offered: an order of 0 cannot be paid on the network.
- **Fixed amount:** greater than 0, up to 7 decimal places, with its asset (any asset a product can be priced in).
- **Minimum order total:** optional; it is in an asset, so a code with a minimum also has an asset. A code with an
  asset (fixed, or any code with a minimum) applies only to carts in that asset.
- **Total must stay above 0:** a code whose discount would reach the whole subtotal does not apply.
- **Rounding:** the discount is rounded down to 7 places, so a shopper never gets more off than the code says. A
  discount that rounds down to 0 does not apply (`That code can't be used on this order.`).
- **What counts as a use:** a placed order that is not cancelled. Cancelling an order gives its use back (the total
  cap and once-per-shopper), in the same transaction that returns its stock.
- **Owners deactivate and reactivate codes; they do not edit or delete them.** Past orders keep the code text and
  the amount they got, so a later change never rewrites an order.
- **Expiry:** the owner picks a date; the code works until the end of that day in the owner's time zone (the
  browser sends that instant).

## What the shopper sees

At checkout, under the lines in **Your order**:

```
Subtotal                         36.50 XLM
Discount code [ SUMMER10   ] [Apply]
Discount (SUMMER10)             −3.65 XLM   [Remove]
Total                            32.85 XLM
```

- Apply checks the code against the current cart and shows the new total, or one of these messages:

  | Case | Message |
  |---|---|
  | Empty | Enter a discount code. |
  | Unknown or deactivated | That code isn't valid. |
  | Expired | That code has expired. |
  | Cap reached | That code has been used up. |
  | Already used by this shopper | You've already used that code. |
  | Below the minimum | That code needs an order of at least {min} {asset}. |
  | Other asset | That code is for orders in {asset}. |
  | Would reach the whole subtotal | That code can't be used on this order. |

- Place order sends the code; the server checks it again inside the order transaction. If it no longer applies
  (used up meanwhile, expired, deactivated, cart changed), the order is not placed: 409 with the same message, the
  code is removed from the form and the shopper sees the full total to try again.
- The order page's Items card, the owner's Orders card and the payment amount use the discounted total; the Items
  and Orders cards also show Subtotal and `Discount (CODE) −amount`. My orders shows the total, as now.

## What the owner sees

`/discounts` (owner-only, like `/products`): a form to create a code (code, kind, percent or amount and asset,
optional minimum, expiry, uses cap, once per shopper) and a list of codes, newest first, each with its terms,
`Used n` (or `Used n of m`), expiry, and Active/Inactive with **Deactivate** or **Reactivate**.

## How

- **Schema (additive):** a `DiscountCode` model (store, code, kind, percent, amount, assetCode, minTotal, expiresAt,
  maxUses, usedCount, oncePerShopper, active, createdAt; unique `[storeId, code]`). `Order` gains `subtotal`,
  `discountCodeId` (set null if ever removed), `discountCode` (the text) and `discountAmount`, all nullable; an
  order without them was placed at full price. Applied with an explicitly authorized `prisma db push` per database.
- **Concurrency:** inside the checkout transaction the code's row is updated first (`usedCount + 1` only where
  active, unexpired and under the cap), which locks it; the once-per-shopper count runs after that lock, so two
  checkouts with the same code are serialized and the last use cannot be taken twice.
- **APIs:** owner `GET`/`POST /api/store/discounts`, `PATCH /api/store/discounts/{id}` (`{ active }`);
  shopper `POST /api/shopper/discount` (check a code against the cart); `POST /api/shopper/checkout` accepts
  `discountCode`. All `private, no-store`; owner writes need the wallet session and same origin, as the other
  owner writes.

## Non-goals

Automatic discounts without a code, discounts on single products or categories, free shipping, stacking two codes,
editing or deleting a code, usage reports beyond the count, rate-limiting code guesses (codes are offers, not
secrets).
