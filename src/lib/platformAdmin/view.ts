import type { Plan } from '@/lib/plans/catalog';
import type { IssueAuthorName, IssueReasonName } from '@/lib/issues/rules';
import type { AccountStatus } from '@/lib/plans/status';

export const billingModes = {
  OFF: 'Billing off',
  SUBSCRIPTIONS: 'Optional subscriptions',
  COMMISSION: 'Commission',
  REQUIRED: 'Plans with limits',
} as const;

export const cadences = { MONTHLY: 'Monthly', YEARLY: 'Yearly' } as const;
export const subscriptionStatuses = { ACTIVE: 'Active', PAUSED: 'Paused', CANCELED: 'Canceled' } as const;
export const ADMIN_PAGE_SIZE = 20;
// The `code` of a 403 that an emailed code solves: the browser is not confirmed, or the change needs a recent code.
export const ADMIN_CODE_REQUIRED = 'admin_code_required';
export const formatMoney = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export const formatDate = (date: string) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));

export type BillingMode = keyof typeof billingModes;
export type Cadence = keyof typeof cadences;
export type SubscriptionStatus = keyof typeof subscriptionStatuses;

export interface BillingPolicy {
  id: string;
  mode: BillingMode;
  commissionBps: number | null;
  effectiveAt: string;
}

export interface MerchantPlan {
  id: string;
  name: string;
  priceCents: number;
  cadence: Cadence;
  archivedAt: string | null;
}

export interface BillingStore {
  id: string;
  name: string | null;
  handle: string | null;
  publishedAt: string | null;
  // The owning account: its wallet, or its email while it has no wallet.
  user: { publicKey: string | null; email: string | null };
}

export interface SubscriptionRecord {
  id: string;
  planName: string;
  priceCents: number;
  cadence: Cadence;
  status: SubscriptionStatus;
  startsAt: string;
  renewsAt: string;
  store: BillingStore;
}

export interface MerchantBillingView {
  mode: BillingMode;
  commissionBps: number | null;
  hasStore: boolean;
  enrollmentOpen: boolean;
  subscription: Pick<SubscriptionRecord, 'planName' | 'priceCents' | 'cadence' | 'status' | 'renewsAt'> | null;
  plans: Pick<MerchantPlan, 'id' | 'name' | 'priceCents' | 'cadence'>[];
  invoices: MerchantInvoiceView[];
  commissions: CommissionEntryView[];
  commissionTotals: CommissionTotalView[];
}

export interface CommissionEntryView {
  id: string;
  policyId: string;
  order: { number: number; store: Pick<BillingStore, 'id' | 'name' | 'handle' | 'user'> };
  assetCode: string;
  rateBps: number;
  paidAt: string;
  paidTxHash: string;
  payable: string;
  originalFee: string;
  balance: string;
  credits: { id: string; amount: string; refund: { refundTxHash: string; refundedAt: string } }[];
}

export interface CommissionTotalView {
  assetCode: string;
  balance: string;
}

export interface MerchantInvoiceView {
  id: string;
  planName: string;
  priceCents: number;
  cadence: Cadence;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  voidedAt: string | null;
  payments: InvoicePaymentView[];
}

export interface InvoicePaymentView {
  id: string;
  amountCents: number;
  reference: string;
  receivedOn: string;
  reversedAt: string | null;
}

export function paidInvoiceCents(payments: Pick<InvoicePaymentView, 'amountCents' | 'reversedAt'>[]) {
  return payments.reduce((total, payment) => total + (payment.reversedAt ? 0 : payment.amountCents), 0);
}

export interface PlatformAuditEntry {
  id: string;
  actor: string;
  action: string;
  targetId: string;
  reason: string;
  details: Record<string, string | number | null>;
  createdAt: string;
}

export interface DashboardPage<T> {
  items: T[];
  total: number;
  page: number;
}

// A held payment whose shopper reported a problem: an admin can decide where the money goes.
export interface HeldProblem {
  orderId: string;
  number: number;
  total: string;
  openedAt: string;
  reason: IssueReasonName;
  store: BillingStore;
  messages: { author: IssueAuthorName; body: string }[];
}

export interface AdminDashboardView {
  heldProblems?: HeldProblem[];
  counts: { stores: number; published: number; activeSubscriptions: number };
  policy: BillingPolicy | null;
  scheduledPolicy: BillingPolicy | null;
  stores: DashboardPage<BillingStore & { account: { plan: string | null; status: AccountStatus; until: string | null } }>;
  settings: { trialDays: number; graceDays: number; billingAddress: string | null };
  // The plans of the REQUIRED mode; `plans` are those of the SUBSCRIPTIONS mode.
  accountPlans: Plan[];
  plans: DashboardPage<MerchantPlan>;
  subscriptions: DashboardPage<SubscriptionRecord>;
  invoices: DashboardPage<MerchantInvoiceView & { subscription: { store: BillingStore } }>;
  commissions: DashboardPage<CommissionEntryView>;
  commissionTotals: CommissionTotalView[];
  audit: DashboardPage<PlatformAuditEntry>;
}
