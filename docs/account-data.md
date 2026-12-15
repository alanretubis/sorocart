# Account data: download and deletion

Approved by the owner on 2026-12-16. The public wording is on `/privacy`; change both together.

## Download

**Account settings → Download my data** calls `GET /api/account/export` and saves one JSON file: the account, plan, plan invoices and, per store, its content, products, discount codes, contact messages, newsletter sign-ups, commission records and orders. `src/lib/account/exportOwner.ts` names every exported field, so a new column is never exported by accident. Sessions, sign-in codes and the store's Google client secret are never included. The file is streamed, with orders in batches.

## Deleting an owner account

`DELETE /api/account` with `{ "confirm": "DELETE" }` (`src/lib/account/deleteOwner.ts`). It is refused while any store has:

- a pending order;
- a refund still owed: a cancelled order that was paid, or a duplicate payment, not fully returned;
- an open order problem.

A platform admin's account is refused until its admin access is removed.

| Deleted | Kept, without names, emails, phone numbers, addresses or messages |
|---|---|
| Sign-in identities, sessions and codes | Orders, items and refunds |
| Store content, products, discount codes, addresses and old addresses | Commission records, and plan invoices that were paid |
| Shopper accounts, carts, contact messages, newsletter sign-ups | The store's name |

Kept records point at their store, account and shopper, so those rows stay, stripped and marked with `deletedAt` (stores and accounts). A row without records is deleted entirely. Because the identities are cleared, the same email, Google account or wallet can sign up again as a new account.

The startup handle backfill skips stores with `deletedAt`, or a deleted store would get an address again. New code that lists stores across accounts must skip them too.

## Deleting a shopper account

`DELETE /api/shopper/account` with `{ "store": "<handle>", "confirm": "DELETE" }`, from **My orders**. It is refused while the shopper has a pending order in that store. It deletes the account, sessions and cart, removes the shopper's details from finished orders and closes an open order problem as withdrawn. Accounts in other stores, contact messages and newsletter sign-ups are separate and stay.
