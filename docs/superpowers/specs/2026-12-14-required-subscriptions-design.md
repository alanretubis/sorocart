# Required subscriptions: store limits, trials, wallet payments and store availability (Project 2)

Status: approved by the owner (2026-12-14). Its per-store plan, first-store and trial rules were replaced by [account plans](2026-12-15-account-plans-design.md).

## Intent

SoroCart already has billing modes, plans, subscriptions, invoices and payments that an admin records by hand, but nothing is enforced: an unpaid store stays live, and nothing ever expires. Project 2 makes the platform admin's billing rules hold for every store. Under a new **Subscriptions required** mode, a store publishes only while its owner has paid, has a free first store, or is in a trial. Owners pay in the app from their own Stellar wallet, with no admin in the loop. Missing a payment leads, after a grace period, to the storefront showing "store unavailable" automatically, and the store comes back as soon as the owner pays.

Earlier decisions this builds on: owners have one or more stores, served at `/s/{handle}` (`2026-12-13-multi-store-handles-design.md`). Billing is per store. Building is always open; publishing is what billing controls.

## Goals

- **Store limit:** a platform-admin setting replaces the `MAX_STORES_PER_OWNER` server setting. It applies in every billing mode.
- **New billing mode:** `REQUIRED` (shown as **Subscriptions required**), alongside off, optional subscriptions and commissions. Admins can schedule it like the other modes.
- **First-store setting:** an admin chooses either **free** (the owner's first store never needs a subscription) or **trial** (a free trial of an admin-set length). Further stores always need a subscription.
- **Paying:** owners pay a store's invoice in **USDC** from their Stellar wallet to the platform's billing address. The payment carries the invoice's memo and is verified on the Stellar network (Testnet by default), like checkout payments. Admins can still record an off-platform payment by hand, and it counts the same.
- **Availability:** a store whose paid period has ended gets a grace period of admin-set length (default 7 days), then becomes unavailable. Paying again makes it available again at once.
- **Status from dates (approach A):** a store's billing status is calculated whenever it is needed, from stored dates and the current admin settings, so enforcement never depends on a scheduled job.
- **Daily job (approach C):** a scheduled job issues renewal invoices ahead of the due date and records status changes for admin history. Enforcement stays correct even if it never runs.

## Non-goals

- XLM payments (they would need a price source; add later if owners ask).
- Paying from local money or banks. Stellar anchors (SEP-24) are evaluated separately; Gaian's documented API is off-ramp only.
- Email or other notifications outside the app. They come with the account page (project 3).
- Commission charging in `REQUIRED` mode. The existing rule keeps commissions and subscriptions apart; past commission records and statements are untouched.
- Prorating, refunds of subscription payments, or plan upgrades mid-period.

## Anti-goals

- A live store must never go dark without notice because of a mode switch, a job failure or clock skew.
- A shopper must never see billing details. The unavailable page says only that the store is temporarily closed.
- One store's payment must never extend another store's period, even when both belong to the same wallet.

## Store billing status

Computed by one function, `storeBillingStatus(store, settings, now)`, used by the storefront, the builder, the switcher, publishing and the admin area.

| Status | When | Can publish / storefront live |
| --- | --- | --- |
| `NOT_REQUIRED` | Mode is not `REQUIRED` | yes |
| `FREE` | `REQUIRED`, store is the owner's first store, first-store setting is free | yes |
| `TRIAL` | `REQUIRED`, first store, setting is trial, `now < trialEndsAt` | yes |
| `ACTIVE` | `now < paidThrough` | yes |
| `GRACE` | the paid period or trial has ended and `now` < its end + grace days; or the store is in its free start (below) | yes |
| `UNAVAILABLE` | after grace | no |

- **Trial start:** a first store's trial starts at its first publish while `REQUIRED` is in effect (or at the switch, for a first store already live then), and `trialEndsAt` is stored at that moment. *(Owner, 2026-12-14.)*
- **Changing the first-store setting:** switching from free to trial applies only to first stores not yet free: a first store already in `FREE` stays free. Existing trials keep their stored end date if the trial length changes. *(Owner, 2026-12-14.)* When an admin saves the change from free to trial (or schedules it), the same transaction sets `Store.freeFirstStoreSince` on every first store that is `FREE` at that moment or at the change's effective time, so they stay free whatever the setting says later. *(Builder-check call.)*
- **Owner's first store:** the oldest store by the owner's existing first-store order (`firstStoreOrder`). Deleting or adding stores never changes which store is first while it exists.
- **Free start at the switch:** when `REQUIRED` takes effect, stores that are already published and have no paid period get the free start. The owner's first store gets free or trial, as set (a trial counted from the switch's effective time). Every other such store is in `GRACE` from the switch until the switch plus one grace period, then `UNAVAILABLE` unless paid. There is only one grace period, not two.
- **Which stores were live at the switch:** `Store` gains `firstPublishedAt`, set on the first publish and never overwritten (backfilled from `publishedAt` for stores published today). A store counts as live at the switch when `firstPublishedAt` is before the mode's `effectiveAt`. The free start is calculated from the policy's `effectiveAt`, so nothing has to run at the moment of the switch. Republishing later keeps the free start. A store first published after the switch gets no free start: it needs the first-store allowance or a payment before publishing. *(Builder-check call.)*
- **Leaving `REQUIRED`:** every status becomes `NOT_REQUIRED`. Stored dates are kept, so switching back resumes from them.
- **Paused subscription:** an admin-paused subscription does not extend `paidThrough`; the store follows its dates.
- **`paidThrough` is derived, not stored:** it is the latest `periodEnd` of the store's paid (not voided) invoices. Reversing a payment or voiding an invoice therefore takes the paid period back automatically, and stores that already paid off-platform under optional subscriptions count without a backfill. *(Builder-check call.)*
- **Paying after a lapse:** paying during `GRACE` continues from the old period end, with no gap. Paying while `UNAVAILABLE` starts the new period at the time of payment, so an owner never pays for days the store was closed. The "Pay now" invoice's `periodStart` follows this rule. *(Builder-check call.)*

## Paying from the wallet

- **Invoice:** "Pay now" on a store's **Subscription** panel ensures there is an open invoice for the store's next period (the existing `MerchantInvoice`, preserving plan name, price and cadence). The invoice gets a unique memo (e.g. `SCB-` plus a short id), shown on the invoice.
- **Payment:** the owner's wallet builds a USDC payment of the invoice's outstanding balance (`priceCents / 100` USDC, seven-decimal Stellar amount) to the platform billing address, with the memo, through the same wallet flow checkout uses (Freighter and the supported wallets).
- **One hash, one use:** a wallet transaction hash can pay only one invoice ever, and never one that also paid an order. Enforce it with a unique index on wallet-payment hashes, checked against `Order.paidTxHash` too. *(Builder-check call.)*
- **Verification:** the server verifies the transaction on Horizon: success, destination is the billing address, asset is USDC from the configured issuer, amount covers the outstanding balance, memo matches the invoice, not already used. Reuse the checkout verifier's building blocks (`src/lib/stellar/verifyTransaction.ts`, `horizon.ts`, `paymentConfig.ts`). On success, record a payment on the invoice with the transaction hash as its reference, mark it paid, and move the store's `paidThrough` to the invoice's period end, all in one transaction. The same hash can never be recorded twice.
- **Platform billing address:** a platform-admin setting (a Stellar public address), not a server environment setting. In `REQUIRED` mode, "Pay now" is hidden until it is set, and the admin area warns about it.
- **Off-platform payments:** an admin's recorded payment that brings an invoice to paid also moves `paidThrough`.

## Daily job

- **Route:** `GET /api/cron/billing`, protected by `Authorization: Bearer ${CRON_SECRET}` (Vercel cron's convention). Scheduled once a day in `vercel.json`. Locally and in tests: `npm run billing:daily`, calling the same function.
- **What it does:** for each store in `REQUIRED` mode that is `ACTIVE` with a subscription and due within 7 days, it issues the renewal invoice if none is open. For each store whose computed status differs from its last recorded status, it records a `StoreBillingEvent` (`storeId`, `from`, `to`, `at`) for admin history.
- **Hosts without Vercel cron:** Docker and other hosts run `npm run billing:daily` from the host's scheduler (documented in `docs/deployment.md`). *(Builder-check call.)*
- **Safety:** idempotent, so running it twice records nothing new. It never changes enforcement: a missed run only delays invoices and history entries.

## Owner experience

- **Builder:** a **Subscription** panel per store shows the plan, status, paid-through or trial-end date and "Pay now". A banner appears for trial ending (7 days before), payment due, grace and unavailable.
- **Store switcher:** each store shows a small status badge for trial, grace and unavailable.
- **Publish:** blocked with a clear message when the status is `UNAVAILABLE`, or for a new store without allowance or payment, with a link to the Subscription panel.
- **Notice of the switch:** when `REQUIRED` is scheduled, owners see a banner with the date and what it means for each of their stores.

## Shopper experience

- An `UNAVAILABLE` store's public pages show "This store is temporarily unavailable." The page has no billing words, is `noindex`, and is not cached.
- Product, cart and checkout APIs refuse new orders for an unavailable store. Existing order pages, order lookup, refunds and issue messages keep working.
- The offline (PWA) copy is not served for an unavailable store once the client is online.

## Platform admin

- **Mode changes and subscriptions:** subscriptions persist across mode changes. The existing rule stays: switching to commissions requires subscriptions to be closed, so leaving `REQUIRED` for commissions is a deliberate admin step. Switching between `REQUIRED`, optional subscriptions and off keeps everything. In `REQUIRED`, enrollment and admin activation work as they do in optional mode. *(Builder-check call.)*

- **Billing settings:** mode (now including **Subscriptions required**), store limit per owner, first store free or trial, trial length in days, grace period in days, and the platform billing address. Changes are audited, and the mode change can be scheduled as today.
- **Stores list:** each row shows the computed billing status and paid-through date. The row's history lists its `StoreBillingEvent`s and payments.

## Data (Prisma, `db push`)

- `PlatformBillingMode` gains `REQUIRED`.
- Settings live in a single-row `PlatformBillingSettings` table: store limit, first-store mode (`FREE` | `TRIAL`), trial days, grace days, billing address. The builder chooses the exact shape; the policy table keeps scheduling the mode.
- `Store` gains `firstPublishedAt DateTime?`, `freeFirstStoreSince DateTime?`, `trialEndsAt DateTime?` (set when a trial starts and kept if the admin later changes the trial length) and `lastBillingStatus` (for the daily job). `paidThrough` and the free start are derived, not stored.
- `MerchantInvoice` gains a unique `memo`; invoice payments keep their existing unique-reference rule, with the transaction hash as reference for wallet payments.
- New `StoreBillingEvent { id, storeId, from, to, at }`.
- All additions are nullable or new, so no rows are at risk. The rollout follows the documented schema step: backup, reviewed diff, approval.

## Constraints

- Stellar **Testnet** by default; no mainnet without a separate decision.
- Strict TypeScript; Shadcn/Tailwind; responsive and PWA-compliant; every user-visible change has a browser test.
- Time in UTC. Tests control the clock through the status function's `now` argument, and a test-only override for the routes, following existing test helpers.
- No secrets in the repo. `CRON_SECRET` lives in the environment; the billing address is a public key stored as a setting.

## Approaches considered

- **A. Status calculated from dates when needed:** always correct, no scheduler, easy to test. No stored log of transitions on its own.
- **B. Daily job drives status:** explicit history, but a failed or late run leaves stores in the wrong state.
- **C. A plus a daily job** for renewal invoices and history: correct enforcement plus a tidy log, at the cost of two mechanisms.
- **Chosen (owner, 2026-12-14):** A and C. Enforcement uses A only; the job adds invoices and history.

## Decided by the owner

- Option 2 for paying (in-app Stellar wallet payments); Gaian and local money evaluated separately (2026-12-14).
- A new **Subscriptions required** mode, set by the admin (2026-12-14).
- A free start for stores already live when the mode takes effect (2026-12-14).
- A and C for status and the daily job (2026-12-14).
- Free first stores stay free when the setting changes to trial; a trial starts at first publish (2026-12-14).
- From the multi-store brainstorm: billing per store; first store free or trial per admin setting; building stays open and publishing needs payment; grace period, then automatically unavailable.

## Calls made in drafting (open to correction)

- USDC only; XLM later.
- Default grace period of 7 days; renewal invoices issued 7 days ahead; trial-ending banner 7 days ahead.
- In-app notices only until project 3.
- The billing address is an admin setting rather than an environment variable, matching the owner's wish to keep wallet addresses out of config.
- A paused subscription does not extend the paid period.

## Left to the builder

The exact settings table shape, memo format, panel layout within the existing builder design, and how the existing optional-subscription opt-in flow maps onto "Pay now" (as long as one store never has two open invoices for the same period).
