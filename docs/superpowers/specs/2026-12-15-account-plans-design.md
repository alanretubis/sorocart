# Account plans: Free, Standard and Premium (Project 2, reworked)

Status: plan table, per-account scope and order of work approved by the owner (2026-12-15). Replaces the per-store plan, first-store and trial rules of [required subscriptions](2026-12-14-required-subscriptions-design.md). That design's USD pricing, USDC wallet payment, payment verification and store availability stay as written.

## Plans

One plan per owner account. It covers all of the account's stores.

| | Free | Standard | Premium |
| --- | --- | --- | --- |
| Monthly price | $0 | $9 | $29 |
| Stores | 1 | 3 | 10 |
| Products (all stores) | 10 | 100 | 1,000 |
| Orders per calendar month, UTC (all stores) | 30 | 300 | 3,000 |
| File storage | 100 MB | 1 GB | 2 GB |

The numbers live in a plans table, seeded with these values. Code, pages and documents read or quote that table. Storage is enforced once uploads (R2) exist.

## When plans apply

Plans and limits are enforced in the **Subscriptions required** mode, which the platform admin turns on or schedules. In other modes nothing changes. Admin suspension works in every mode.

## Account status

Calculated from stored dates when needed, as before.

| Status | When | Stores live |
| --- | --- | --- |
| `NOT_REQUIRED` | Another billing mode | yes |
| `FREE` | No paid plan or trial | yes |
| `TRIAL` | Standard trial, 14 days, started by the owner, once per account | yes |
| `ACTIVE` | Paid period running | yes |
| `GRACE` (past due) | Paid period ended less than 7 days ago | yes |
| `UNAVAILABLE` | After grace, until paid or moved to Free | no |
| `SUSPENDED` | An admin suspended the account | no |

Trial and grace lengths are the existing admin settings. A trial that ends returns the account to Free.

## Limits

- At a limit the owner cannot add a store or product and sees an upgrade prompt. Nothing existing is removed or hidden.
- At the order limit checkout refuses new orders with words that do not mention billing. Existing orders keep working.
- Checks run inside the transaction that adds the row, under a lock on the account, so two requests at once cannot pass a limit.
- An account already above its plan when the mode starts, or when a trial or plan ends, keeps its stores live but cannot add more. *(Drafting call: no live store closes because of a mode switch.)*

## Changing plan

- **Upgrade:** pay the plan's invoice from the wallet. The new period starts at payment. Unused days of the old plan are not credited, and the owner is told before paying.
- **Renew:** pay before the end or during grace and the new period continues from the old end. After that it starts at payment.
- **Downgrade or cancel:** takes effect at the end of the paid period and can be undone until then. It needs current stores, products and storage to fit the lower plan. Cancel means moving to Free.
- **Unavailable:** the owner can pay, or move to Free at once if the account fits it.

## Admin

Suspend or lift suspension of an account, with a reason, in the audit log. The stores list shows the account's plan and status. A platform admin account cannot be suspended until its admin access is removed.

## Left out for now

Proration, yearly plans, the daily job (status does not need it), and editing plan numbers in the admin area.
