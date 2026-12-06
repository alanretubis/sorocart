# Platform admin and merchant billing

The platform dashboard is at `/admin`. Open it with a wallet whose public Stellar address is in `PLATFORM_ADMIN_WALLETS`, a comma-separated list configured on the application server. Use a dedicated admin wallet. Wallet verification and the server allowlist protect each admin API request. An unlisted wallet has the same merchant capabilities it had before. Add or remove platform access through the deployment configuration.

## Billing controls

- **Stores** lists merchants by store name or wallet address. Once the subscription mode is active, an admin can record a merchant's opt-in from that store's row.
- **Billing settings** offers billing off, optional subscriptions, and commissions. Changes can apply immediately or at midnight UTC on a selected future date. Admins can cancel a scheduled change before it takes effect. Set a commission as a percentage with up to two decimal places. The commission switch requires closed merchant subscriptions. A scheduled switch prevents new enrollments.
- **Plans** manages monthly and yearly USD plans. Admins can create, edit, and archive plans. Existing records keep their original plan terms and price.
- **Subscriptions** shows current and historical records. Admins can pause, resume, end, or correct an enrolled merchant's renewal date. Ended records remain in history. Platform policy and subscription actions require a reason.
- **Audit log** records the verified admin wallet, time, reason, and relevant before-and-after values in the same transaction as each change.

Store owners can opt into an available plan under **Store Settings → Dashboard → Merchant billing** when optional subscriptions are enabled. Enrollment saves the displayed terms and a renewal date in UTC. The audit log records which wallet opted in. Admins handle cancellations and pauses.

Admins can issue an invoice from an active subscription record while subscription billing is enabled. Each invoice covers one plan interval starting on the selected UTC date and preserves the subscription price. The Invoices tab lists issued and voided records. Voiding preserves the original invoice, and both actions require a reason in the audit log. Store owners can view their recent invoices under Merchant billing.

Admins can record USD payments received outside SoroCart from the **Invoices** tab. Partial payments reduce the outstanding balance, and a zero balance marks the invoice paid. The same reference can only be applied once per invoice while its record is active. An admin can reverse a mistaken entry with an audit reason. Reversal retains the original entry and restores the balance. An invoice can be voided once all recorded payments are reversed. Store owners can review balances and payment history for their own invoices.

The **Commissions** tab shows fees on newly verified Stellar payments when commission billing was effective at the payment time. An entry preserves the policy rate and original fee. The fee uses the lesser of the discounted order total and the primary payment, rounded down to seven decimal places in the original asset. Duplicate transfers and previously settled orders do not create entries. Verified refunds against the primary payment can append credits. A refund of an overpayment reduces the fee only when net received falls below the order total. Merchants can see their recent entries and net totals by asset under Merchant billing.

Billing entries record amounts only. Automatic charges and collection are follow-up features because checkout pays the merchant directly. See [Phase 17](roadmap.md#phase-17-platform-admin-and-merchant-billing-priority-proposed).
