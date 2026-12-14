# Platform admin and merchant billing

The platform dashboard is at `/admin`. Open it with a wallet whose public Stellar address is in the `PlatformAdmin` table. Use a dedicated admin wallet. Wallet verification and the table protect each admin API request. A wallet that is not listed has the same merchant capabilities it had before.

## Managing admins

Grant access with `npm run --silent admin:add -- G… [--note "…"]`, remove it with `npm run --silent admin:remove -- G…` (the last admin cannot be removed) and list admins with `npm run --silent admin:list`. Use `--silent`: otherwise npm echoes the arguments. Run them where `DATABASE_URL` points at the target database: in the app container, or for Vercel from an operator shell holding the target database URL. Adding is safe to repeat, and each change is written to the audit log with the actor `cli`. The command takes a public address only, never a secret key. If a secret key (starting with `S`) is pasted by mistake, treat it as exposed (it is in shell history) and rotate that wallet.

**Operator shell (Vercel).** Use a checkout of the deployed revision, run `npm ci --ignore-scripts` and `node_modules/.bin/prisma generate`, and export `DATABASE_URL` in the shell, preferably the direct (non-pooled) URL. The script does not read `.env` files.

**Local Docker.** The compose file no longer passes `PLATFORM_ADMIN_WALLETS`. After pulling this change, run `npm run --silent admin:add -- G…` once in the app container.

`PLATFORM_ADMIN_WALLETS` is deprecated. For one release a wallet listed there is still admitted and the server logs a warning; the next release removes the setting. During the transition `admin:remove` does not revoke a wallet still listed there; remove it from the setting too.

## Billing controls

- **Stores** lists one row per store, with its name (or handle when unnamed), handle and owner wallet. One wallet can own several stores; searching by wallet lists all of them, and a search also matches a store's name or handle. A published store's handle links to its storefront. Once the subscription mode is active, an admin can record a merchant's opt-in from that store's row.
- **One store per action.** Every admin action that creates or changes a store's billing records (statements and their payments, subscriptions, invoices and invoice payments) names the store by `storeId`. A request that names only a wallet is refused with "Choose a store.", an unknown store is "Store not found.", and a record from another store is treated as not found. The audit entry records the `storeId`.
- **Billing settings** offers billing off, optional subscriptions, and commissions. Changes can apply immediately or at midnight UTC on a selected future date. Admins can cancel a scheduled change before it takes effect. Set a commission as a percentage with up to two decimal places. The commission switch requires closed merchant subscriptions. A scheduled switch prevents new enrollments.
- **Plans** manages monthly and yearly USD plans. Admins can create, edit, and archive plans. Existing records keep their original plan terms and price.
- **Subscriptions** shows current and historical records. Admins can pause, resume, end, or correct an enrolled merchant's renewal date. Ended records remain in history. Platform policy and subscription actions require a reason.
- **Audit log** records the verified admin wallet, time, reason, and relevant before-and-after values in the same transaction as each change.

Store owners can opt into an available plan under **Store Settings → Dashboard → Merchant billing** when optional subscriptions are enabled. Enrollment saves the displayed terms and a renewal date in UTC. The audit log records which wallet opted in. Admins handle cancellations and pauses.

Admins can issue an invoice from an active subscription record while subscription billing is enabled. Each invoice covers one plan interval starting on the selected UTC date and preserves the subscription price. The Invoices tab lists issued and voided records. Voiding preserves the original invoice, and both actions require a reason in the audit log. Store owners can view their recent invoices under Merchant billing.

Admins can record USD payments received outside SoroCart from the **Invoices** tab. Partial payments reduce the outstanding balance, and a zero balance marks the invoice paid. The same reference can only be applied once per invoice while its record is active. An admin can reverse a mistaken entry with an audit reason. Reversal retains the original entry and restores the balance. An invoice can be voided once all recorded payments are reversed. Store owners can review balances and payment history for their own invoices.

The **Commissions** tab shows fees on newly verified Stellar payments when commission billing was effective at the payment time. An entry preserves the policy rate and original fee. The fee uses the lesser of the discounted order total and the primary payment, rounded down to seven decimal places in the original asset. Duplicate transfers and previously settled orders do not create entries. Verified refunds against the primary payment can append credits. A refund of an overpayment reduces the fee only when net received falls below the order total. Merchants can see their recent entries and net totals by asset under Merchant billing.

The **Statements** tab lets admins preview and issue a commission statement for one store, a closed UTC billing month, and an asset. Choose **Prepare statement** on the store's row under **Stores** first. Issuance freezes the selected fees and credits. Unallocated older entries are picked up at the next eligible cutoff, and a net credit carries into the next statement for the same merchant and asset. If entries change between preview and issuance, refresh the preview. Store owners can see their own statement history and source transactions under Merchant billing.

Admins can record and reverse separately received payments against a positive statement balance. Payments stay in XLM or USDC as issued, support partial amounts, and require a reference and an audit reason. Automatic collection remains a follow-up because checkout pays the merchant directly. See [Phase 17](roadmap.md#phase-17-platform-admin-and-merchant-billing-priority-proposed).

## Commission statements implementation and rollout plan

1. **Add the statement tables.** A statement belongs to one store, asset, and closed UTC month. Its lines link to the original commission or verified refund credit. Unique source links and a unique store, asset, and month prevent duplicate allocation. A reference to the prior negative statement records where carried credit came from.
2. **Preview and issue.** The admin API selects unallocated fees and credits through the month's cutoff and returns an itemized preview. It includes late entries from earlier months. Issuance recomputes the preview in a serializable transaction, checks that it still matches, and writes the snapshot, source links, and audit entry together. Statements for each store and asset are issued in chronological order.
3. **Record settlement.** Record separately received payments in the statement asset to seven decimal places. Reject overpayments and active duplicate references for the asset. Reversal preserves the payment and restores the outstanding balance. Issue, payment, and reversal actions require an audit reason.
4. **Verify wallet access and billing behavior.** Check that admins can preview, issue, and reconcile, and store owners can read only their own statements. Cover stale previews, simultaneous issuance, refund credits, credit carry-forward, rounding, partial and full settlement, reversals, and desktop and mobile layouts. Use the prior Testnet example of a 0.25 XLM fee and a 0.125 XLM refund credit to verify the 0.125 XLM net amount when both entries fall in the same statement.
5. **Roll out locally.** After the full local Docker hook passes and the PR is merged, review the schema diff and verify a database backup before recreating the local app with the new Prisma client. Confirm that the three statement tables exist, then preview a closed month and review the resulting merchant view with an authorized test wallet. Use the disposable database for issuance and reversal checks.
