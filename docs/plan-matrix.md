# Plan matrix and roles

## Plans

One plan covers an owner account and all of its stores. The numbers come from `src/lib/plans/catalog.ts`, which fills the `AccountPlan` table; `/pricing` and `/terms` read that table.

| | Free | Standard | Premium |
|---|---|---|---|
| Price per month | $0 | $9 | $29 |
| Stores | 1 | 3 | 10 |
| Products, all stores | 10 | 100 | 1,000 |
| Orders per calendar month (UTC), all stores | 30 | 300 | 3,000 |
| File storage | 100 MB | 1 GB | 2 GB |

Prices are in US dollars and paid in Testnet USDC, one month at a time. Nothing renews by itself.

Limits apply while the platform admin has **Plans with limits** on.

## At a limit

| Limit | What happens |
|---|---|
| Stores, products | The owner cannot add another and is offered an upgrade. Nothing existing is removed. |
| Orders | Checkout takes no new orders until next month or an upgrade. Shoppers are not told about billing. |
| File storage | A new upload is refused. Existing pictures stay. |

The check and the new row are in one transaction that locks the account, so two requests at once cannot pass a limit.

## Plan status

| Status | When | Stores open |
|---|---|---|
| Free | No paid plan or trial | Yes |
| Trial | Standard for 14 days, once per account | Yes |
| Active | During a paid month | Yes |
| Past due | Up to 7 days after a paid month ends | Yes |
| Unavailable | After that, until the owner pays or moves to Free | No |
| Suspended | An admin suspended the account | No |

The trial and past-due lengths are admin settings; 14 and 7 days are the defaults. An upgrade starts when it is paid. A downgrade or cancellation takes effect at the end of the paid month.

## Roles

| | Platform admin | Store owner (tenant) | Shopper (tenant user) |
|---|---|---|---|
| Belongs to | The platform | Their own account | One store |
| Plans, billing settings, suspensions, audit log | Yes | No | No |
| Stores, products, discounts, pages | Own stores only | Own stores only | No |
| Orders and refunds | Own stores only | Own stores only | Own orders in that store |
| Download or delete own account | Download; deletion after admin access is removed | Yes | Delete |

There is no separate staff role: shoppers are the tenant's users. The same person shopping in two stores has two separate shopper accounts.

**Isolation.** The signed-in session decides the account, never an id or wallet sent by the browser. A store that belongs to someone else answers exactly like one that does not exist (404), so nobody can find out which stores exist by guessing.
