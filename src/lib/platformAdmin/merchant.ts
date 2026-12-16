import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { createSubscription, retrySerializable } from './billing';
import { currentBillingPolicy, invoicePayments, openSubscription, scheduledBillingPolicy } from './dashboard';
import { nextRenewal } from './calendar';
import { readCommissionRows, readCommissionTotals } from './commissionLedger';

const planTerms = { id: true, name: true, priceCents: true, cadence: true } as const;
const subscriptionDetails = { planName: true, priceCents: true, cadence: true, status: true, renewsAt: true } as const;

function findStore(storeId: string, db: Pick<typeof prisma, 'store'> = prisma) {
  return db.store.findUnique({ where: { id: storeId }, select: { id: true } });
}

// Owner billing for one store. `storeId` is a store the caller has verified the session wallet owns, or null
// for a wallet with no store yet (hasStore false).
export async function readMerchantBilling(storeId: string | null) {
  const now = new Date();
  const [store, policy, scheduled] = await Promise.all([
    storeId === null ? null : findStore(storeId), currentBillingPolicy(prisma, now), scheduledBillingPolicy(prisma, now),
  ]);
  const mode = policy?.mode ?? 'OFF';
  const enrollmentOpen = mode === 'SUBSCRIPTIONS' && scheduled?.mode !== 'COMMISSION';
  const [subscription, plans, invoices, commissions, commissionTotals] = await Promise.all([
    store ? prisma.merchantSubscription.findFirst({
      where: { storeId: store.id, ...openSubscription }, select: subscriptionDetails,
    }) : null,
    store && enrollmentOpen ? prisma.merchantBillingPlan.findMany({
      where: { archivedAt: null }, select: planTerms, orderBy: [{ priceCents: 'asc' }, { id: 'asc' }],
    }) : [],
    store ? prisma.merchantInvoice.findMany({
      where: { subscription: { storeId: store.id } },
      select: {
        id: true, planName: true, priceCents: true, cadence: true, periodStart: true, periodEnd: true,
        issuedAt: true, voidedAt: true, payments: invoicePayments,
      },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      take: 20,
    }) : [],
    store ? readCommissionRows({ order: { storeId: store.id } }, 20) : [],
    store ? readCommissionTotals({ order: { storeId: store.id } }) : [],
  ]);
  return { mode, commissionBps: policy?.commissionBps ?? null, hasStore: Boolean(store), enrollmentOpen, subscription, plans, invoices, commissions, commissionTotals };
}

// `owner.storeId` is a store the caller has verified the signed-in account owns; `owner.actor` names that
// account in the audit log.
export async function enrollMerchant(owner: { storeId: string; actor: string }, input: Record<string, unknown>) {
  const { id, name, priceCents, cadence } = input;
  if ('storeId' in input || typeof id !== 'string' || !id || id.length > 100) {
    throw new ApiError(400, 'Choose a billing plan for your store.');
  }
  return retrySerializable(async (tx) => {
    const now = new Date();
    const [store, policy, scheduled, plan] = await Promise.all([
      findStore(owner.storeId, tx), currentBillingPolicy(tx, now), scheduledBillingPolicy(tx, now),
      tx.merchantBillingPlan.findFirst({ where: { id, archivedAt: null }, select: planTerms }),
    ]);
    if (!store) throw new ApiError(409, 'Save your store before choosing a plan.');
    if (policy?.mode !== 'SUBSCRIPTIONS' || scheduled?.mode === 'COMMISSION') {
      throw new ApiError(409, 'Subscription enrollment is currently closed.');
    }
    if (!plan || plan.name !== name || plan.priceCents !== priceCents || plan.cadence !== cadence) {
      throw new ApiError(409, 'This plan has changed or is unavailable. Refresh the plans before continuing.');
    }
    return createSubscription(tx, owner.actor, 'Store owner opted in', store.id, plan, now, nextRenewal(now, plan.cadence));
  });
}
