export const billingModes = {
  OFF: 'Billing off',
  SUBSCRIPTIONS: 'Optional subscriptions',
  COMMISSION: 'Commission',
} as const;

export const cadences = { MONTHLY: 'Monthly', YEARLY: 'Yearly' } as const;
export const subscriptionStatuses = { ACTIVE: 'Active', PAUSED: 'Paused', CANCELED: 'Canceled' } as const;
export const ADMIN_PAGE_SIZE = 20;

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
  publishedAt: string | null;
  user: { publicKey: string };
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

export interface AdminDashboardView {
  counts: { stores: number; published: number; activeSubscriptions: number };
  policy: BillingPolicy | null;
  scheduledPolicy: BillingPolicy | null;
  stores: DashboardPage<BillingStore>;
  plans: DashboardPage<MerchantPlan>;
  subscriptions: DashboardPage<SubscriptionRecord>;
  audit: DashboardPage<PlatformAuditEntry>;
}
