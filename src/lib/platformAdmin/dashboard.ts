import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings } from '@/lib/billing/settings';
import { loadAccountBilling } from '@/lib/billing/status';
import { readPlans } from '@/lib/plans/limits';
import { ADMIN_PAGE_SIZE } from './view';
import { commissionFilter, readCommissionRows, readCommissionTotals } from './commissionLedger';

const storeSelect = {
  id: true, name: true, handle: true, publishedAt: true, user: { select: { publicKey: true, email: true } },
} as const;

export const invoicePayments = {
  orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
  select: { id: true, amountCents: true, reference: true, receivedOn: true, reversedAt: true },
} satisfies Prisma.MerchantInvoicePaymentFindManyArgs;

const pageParam = (query: URLSearchParams, key: string) => {
  const page = Number(query.get(key));
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100_000) : 1;
};

async function pageOf<T>(page: number, count: Promise<number>, fetch: (skip: number) => Promise<T[]>) {
  const total = await count;
  const current = Math.min(page, Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE)));
  return { items: await fetch((current - 1) * ADMIN_PAGE_SIZE), total, page: current };
}

export const openSubscription = { status: { in: ['ACTIVE', 'PAUSED'] } } satisfies Prisma.MerchantSubscriptionWhereInput;

export function currentBillingPolicy(db: Prisma.TransactionClient, now: Date) {
  return db.platformBillingPolicy.findFirst({
    where: { canceledAt: null, effectiveAt: { lte: now } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
  });
}

export function scheduledBillingPolicy(db: Prisma.TransactionClient, now: Date) {
  return db.platformBillingPolicy.findFirst({
    where: { canceledAt: null, effectiveAt: { gt: now } }, orderBy: [{ effectiveAt: 'asc' }, { id: 'asc' }],
  });
}

// The longest-waiting first; the next ones show once these are decided.
async function readHeldProblems() {
  const open = { status: { not: 'CLOSED' } } satisfies Prisma.OrderIssueWhereInput;
  const orders = await prisma.order.findMany({
    where: { heldPayment: { status: 'HELD', intent: null }, issues: { some: open } }, orderBy: { createdAt: 'asc' }, take: ADMIN_PAGE_SIZE,
    select: {
      id: true, number: true, total: true, assetCode: true, store: { select: storeSelect },
      issues: { where: open, orderBy: { openedAt: 'desc' }, take: 1, select: {
        reason: true, openedAt: true, messages: { where: { body: { not: '' } }, orderBy: { createdAt: 'asc' }, select: { author: true, body: true } },
      } },
    },
  });
  return orders.map(({ id, number, total, assetCode, store, issues: [issue] }) => ({ orderId: id, number, total: `${total.toFixed()} ${assetCode}`, store, ...issue }));
}

export async function readDashboard(query: URLSearchParams) {
  const now = new Date();
  const search = query.get('q')?.trim().slice(0, 100);
  // One row per store: a wallet or email search lists every store that owner account has.
  const storesFilter: Prisma.StoreWhereInput = search ? { deletedAt: null, OR: [
    { name: { contains: search, mode: 'insensitive' } },
    { handle: { contains: search.toLowerCase() } },
    { user: { publicKey: { contains: search.toUpperCase() } } },
    // Owner emails are stored lowercase (normalizeShopperEmail).
    { user: { email: { contains: search.toLowerCase() } } },
  ] } : { deletedAt: null };
  const planQuery = query.get('plan')?.trim().slice(0, 100);
  const planFilter: Prisma.MerchantBillingPlanWhereInput = planQuery ? { name: { contains: planQuery, mode: 'insensitive' } } : {};
  const commissionsFilter = commissionFilter(query);

  const [storeCount, published, activeSubscriptions, policy, scheduledPolicy, stores, plans, subscriptions, invoices, commissions, commissionTotals, audit] = await Promise.all([
    prisma.store.count({ where: { deletedAt: null } }),
    prisma.store.count({ where: { publishedAt: { not: null } } }),
    prisma.merchantSubscription.count({ where: { status: 'ACTIVE' } }),
    currentBillingPolicy(prisma, now),
    scheduledBillingPolicy(prisma, now),
    pageOf(pageParam(query, 'stores'), prisma.store.count({ where: storesFilter }), (skip) =>
      prisma.store.findMany({ where: storesFilter, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { ...storeSelect, userId: true }, skip, take: ADMIN_PAGE_SIZE })),
    pageOf(pageParam(query, 'plans'), prisma.merchantBillingPlan.count({ where: planFilter }), (skip) =>
      prisma.merchantBillingPlan.findMany({ where: planFilter, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }, { id: 'asc' }], skip, take: ADMIN_PAGE_SIZE })),
    pageOf(pageParam(query, 'subscriptions'), prisma.merchantSubscription.count(), (skip) =>
      prisma.merchantSubscription.findMany({ include: { store: { select: storeSelect } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: ADMIN_PAGE_SIZE })),
    pageOf(pageParam(query, 'invoices'), prisma.merchantInvoice.count(), (skip) =>
      prisma.merchantInvoice.findMany({
        include: { subscription: { select: { store: { select: storeSelect } } }, payments: invoicePayments },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: ADMIN_PAGE_SIZE,
      })),
    pageOf(pageParam(query, 'commissions'), prisma.merchantCommission.count({ where: commissionsFilter }), (skip) =>
      readCommissionRows(commissionsFilter, ADMIN_PAGE_SIZE, skip)),
    readCommissionTotals(commissionsFilter),
    pageOf(pageParam(query, 'audit'), prisma.platformAdminAudit.count(), (skip) =>
      prisma.platformAdminAudit.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: ADMIN_PAGE_SIZE })),
  ]);

  // Plan and status of the accounts behind the stores on this page; one account can own several of them.
  const owners = Array.from(new Set(stores.items.map((item) => item.userId)));
  const billing = new Map(await Promise.all(owners.map(async (id) => [id, await loadAccountBilling(id, now)] as const)));
  const [{ trialDays, graceDays, billingAddress }, accountPlans, heldProblems] = await Promise.all([readBillingSettings(), readPlans(), readHeldProblems()]);
  const storeRows = { ...stores, items: stores.items.map(({ userId, ...item }) => {
    const { plan, status, until } = billing.get(userId)!;
    return { ...item, account: { plan, status, until } };
  }) };

  return { settings: { trialDays, graceDays, billingAddress }, counts: { stores: storeCount, published, activeSubscriptions }, policy, scheduledPolicy, stores: storeRows, accountPlans, plans, subscriptions, invoices, commissions, commissionTotals, audit, heldProblems };
}
