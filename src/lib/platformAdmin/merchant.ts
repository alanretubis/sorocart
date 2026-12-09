import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { createSubscription, retrySerializable } from './billing';
import { currentBillingPolicy, invoicePayments, openSubscription, scheduledBillingPolicy } from './dashboard';
import { nextRenewal } from './calendar';
import { readCommissionRows, readCommissionTotals } from './commissionLedger';

const planTerms = { id: true, name: true, priceCents: true, cadence: true } as const;
const subscriptionDetails = { planName: true, priceCents: true, cadence: true, status: true, renewsAt: true } as const;

function findStore(publicKey: string, db: Pick<typeof prisma, 'store'> = prisma) {
  return db.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });
}

export async function readMerchantBilling(publicKey: string) {
  const now = new Date();
  const [store, policy, scheduled] = await Promise.all([
    findStore(publicKey), currentBillingPolicy(prisma, now), scheduledBillingPolicy(prisma, now),
  ]);
  const mode = policy?.mode ?? 'OFF';
  const enrollmentOpen = mode === 'SUBSCRIPTIONS' && scheduled?.mode !== 'COMMISSION';
  const commissionScope = { order: { store: { user: { publicKey } } } };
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
    store ? readCommissionRows(commissionScope, 20) : [],
    store ? readCommissionTotals(commissionScope) : [],
  ]);
  return { mode, commissionBps: policy?.commissionBps ?? null, hasStore: Boolean(store), enrollmentOpen, subscription, plans, invoices, commissions, commissionTotals };
}

export async function enrollMerchant(publicKey: string, input: Record<string, unknown>) {
  const { id, name, priceCents, cadence } = input;
  if ('storeId' in input || typeof id !== 'string' || !id || id.length > 100) {
    throw new ApiError(400, 'Choose a billing plan for your store.');
  }
  return retrySerializable(async (tx) => {
    const now = new Date();
    const [store, policy, scheduled, plan] = await Promise.all([
      findStore(publicKey, tx), currentBillingPolicy(tx, now), scheduledBillingPolicy(tx, now),
      tx.merchantBillingPlan.findFirst({ where: { id, archivedAt: null }, select: planTerms }),
    ]);
    if (!store) throw new ApiError(409, 'Save your store before choosing a plan.');
    if (policy?.mode !== 'SUBSCRIPTIONS' || scheduled?.mode === 'COMMISSION') {
      throw new ApiError(409, 'Subscription enrollment is currently closed.');
    }
    if (!plan || plan.name !== name || plan.priceCents !== priceCents || plan.cadence !== cadence) {
      throw new ApiError(409, 'This plan has changed or is unavailable. Refresh the plans before continuing.');
    }
    return createSubscription(tx, publicKey, 'Store owner opted in', store.id, plan, now, nextRenewal(now, plan.cadence));
  });
}
