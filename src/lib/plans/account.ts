import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { lockKey } from '@/lib/db/lockKey';
import { ApiError } from '@/lib/auth/http';
import { readBillingSettings } from '@/lib/billing/settings';
import { loadAccountBilling } from '@/lib/billing/status';
import { isPlanKey, planRank, type PlanKey } from '@/lib/plans/catalog';
import { readPlan, readPlans, readUsage } from '@/lib/plans/limits';
import { nextPeriod, overLimits } from '@/lib/plans/status';
import type { PlanPayment, PlanView } from '@/lib/plans/view';
import { fetchRecentPayments, fetchTransactionPayments } from '@/lib/stellar/horizon';
import { paymentSettles, type HorizonPayment } from '@/lib/stellar/payment';
import { incomingHashUsed, lockPaymentHash } from '@/lib/stellar/paymentClaims';
import { horizonBaseUrl, NETWORK_PASSPHRASE, paymentsEnabled, usdcIssuer } from '@/lib/stellar/paymentConfig';

const DAY_MS = 86_400_000;
// A plan can be renewed from this long before its paid period ends.
const RENEW_DAYS = 7;
const MEMO_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const NOT_REQUIRED = 'Plans are not in use right now.';
const SUSPENDED = 'Your account is suspended, so its plan cannot be changed.';
const LIMIT_NAMES = { stores: 'stores', products: 'products', storageMb: 'file storage' } as const;

// "SCB-" plus 10 characters. The prefix keeps plan payments apart from order payments ("SC-").
function newInvoiceMemo(): string {
  let id = '';
  for (let i = 0; i < 10; i++) id += MEMO_ALPHABET[randomInt(MEMO_ALPHABET.length)];
  return `SCB-${id}`;
}

const usdc = (cents: number) => (cents / 100).toFixed(2);

export async function readPlanView(userId: string, now: Date): Promise<PlanView> {
  const [billing, plans, usage, settings, row, invoices] = await Promise.all([
    loadAccountBilling(userId, now), readPlans(), readUsage(userId, now), readBillingSettings(),
    prisma.accountSubscription.findUnique({ where: { userId }, select: { suspendedReason: true } }),
    prisma.accountInvoice.findMany({ where: { userId, paidAt: { not: null } }, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: 12 }),
  ]);
  const { facts } = billing;
  return {
    required: billing.required, status: billing.status, plan: billing.plan, until: billing.until?.toISOString() ?? null,
    paidPlan: facts.paidPlan,
    // A change still ahead; once the paid period is over it has taken effect.
    nextPlan: facts.paidThrough && now < facts.paidThrough ? facts.nextPlan : null,
    renewFrom: billing.status === 'ACTIVE' && facts.paidThrough ? new Date(facts.paidThrough.getTime() - RENEW_DAYS * DAY_MS).toISOString() : null,
    canTrial: billing.status === 'FREE' && !facts.trialEndsAt && !facts.paidPlan, trialDays: settings.trialDays,
    canPay: paymentsEnabled() && !!settings.billingAddress && !!usdcIssuer(),
    suspendedReason: facts.suspendedAt ? row?.suspendedReason ?? null : null,
    plans, usage,
    invoices: invoices.map((i) => ({
      id: i.id, planName: i.planName, priceCents: i.priceCents, paidAt: i.paidAt!.toISOString(),
      periodStart: i.periodStart!.toISOString(), periodEnd: i.periodEnd!.toISOString(), txHash: i.txHash!,
    })),
  };
}

// Runs a change of the account's plan under its lock, refusing it when plans are not in use or the account is suspended.
async function changeAccount<T>(userId: string, now: Date, work: (tx: Prisma.TransactionClient, billing: Awaited<ReturnType<typeof loadAccountBilling>>) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    const billing = await loadAccountBilling(userId, now, tx);
    if (!billing.required) throw new ApiError(409, NOT_REQUIRED);
    if (billing.status === 'SUSPENDED') throw new ApiError(403, SUSPENDED);
    return work(tx, billing);
  });
}

// One trial of Standard per account, for accounts that never paid.
export async function startTrial(userId: string, now: Date): Promise<void> {
  await changeAccount(userId, now, async (tx, { status, facts }) => {
    if (status !== 'FREE' || facts.trialEndsAt || facts.paidPlan) throw new ApiError(409, 'Your account has already used its trial or has a paid plan.');
    const trialEndsAt = new Date(now.getTime() + (await readBillingSettings(tx)).trialDays * DAY_MS);
    await tx.accountSubscription.upsert({ where: { userId }, update: { trialEndsAt }, create: { userId, trialEndsAt } });
  });
}

// A move to a lower plan, or to Free (a cancellation). It takes effect when the paid period ends, or at once when that is
// over. Only an account that fits the lower plan can move.
export async function moveDown(userId: string, target: unknown, now: Date): Promise<void> {
  if (!isPlanKey(target)) throw new ApiError(400, 'Choose a plan.');
  await changeAccount(userId, now, async (tx, { status, facts }) => {
    if (!facts.paidPlan || !['ACTIVE', 'GRACE', 'UNAVAILABLE'].includes(status)) throw new ApiError(409, 'Your account has no paid plan to change.');
    if (planRank(target) >= planRank(facts.paidPlan)) throw new ApiError(409, 'Pay for this plan to move to it.');
    const plan = await readPlan(target, tx);
    const over = overLimits(await readUsage(userId, now, tx), plan.limits);
    if (over.length > 0) {
      throw new ApiError(409, `Your account has more ${over.map((key) => LIMIT_NAMES[key]).join(' and ')} than ${plan.name} includes. Remove some, then try again.`);
    }
    await tx.accountSubscription.update({ where: { userId }, data: { nextPlan: target } });
  });
}

// Takes back a downgrade or cancellation that has not taken effect yet.
export async function keepPlan(userId: string, now: Date): Promise<void> {
  await changeAccount(userId, now, async (tx, { status, facts }) => {
    if (status !== 'ACTIVE' || !facts.nextPlan) throw new ApiError(409, 'There is no plan change to undo.');
    await tx.accountSubscription.update({ where: { userId }, data: { nextPlan: null } });
  });
}

// The invoice to pay for one month of `target`, reusing an unpaid one for the same plan and price. An earlier payment
// whose confirmation never reached us is found first, so the owner is not asked to pay twice: then `paid` is true.
export async function preparePayment(userId: string, target: unknown, now: Date): Promise<{ paid: true } | { paid: false; payment: PlanPayment }> {
  if (!isPlanKey(target) || target === 'FREE') throw new ApiError(400, 'Choose a paid plan.');
  const { billingAddress } = await readBillingSettings();
  const issuer = usdcIssuer();
  if (!paymentsEnabled() || !billingAddress || !issuer) throw new ApiError(409, 'Plan payments are not set up yet.');
  if (await settleOpenInvoices(userId, billingAddress, now)) return { paid: true };
  const invoice = await changeAccount(userId, now, async (tx, { status, facts }) => {
    if (status === 'ACTIVE' && facts.paidPlan && facts.paidThrough) {
      if (planRank(target) < planRank(facts.paidPlan)) throw new ApiError(409, 'Move to a lower plan at the end of your paid period.');
      if (target === facts.paidPlan && now.getTime() < facts.paidThrough.getTime() - RENEW_DAYS * DAY_MS) {
        throw new ApiError(409, `You can renew in the last ${RENEW_DAYS} days of your paid period.`);
      }
    }
    const plan = await readPlan(target, tx);
    const open = await tx.accountInvoice.findFirst({ where: { userId, planKey: target, priceCents: plan.priceCents, paidAt: null }, orderBy: { issuedAt: 'desc' } });
    return open ?? tx.accountInvoice.create({ data: { userId, planKey: target, planName: plan.name, priceCents: plan.priceCents, memo: newInvoiceMemo(), issuedAt: now } });
  });
  return { paid: false, payment: {
    invoiceId: invoice.id, planName: invoice.planName, amount: usdc(invoice.priceCents), memo: invoice.memo, destination: billingAddress,
    usdcIssuer: issuer, networkPassphrase: NETWORK_PASSPHRASE, horizonUrl: horizonBaseUrl(),
  } };
}

type Invoice = { id: string; userId: string; planKey: string; priceCents: number; memo: string };

const paysInvoice = (payment: HorizonPayment, invoice: Invoice, destination: string) => paymentSettles(
  payment, { paymentMemo: invoice.memo, total: new Prisma.Decimal(invoice.priceCents).div(100), asset: 'USDC' }, { destination, usdcIssuer: usdcIssuer() },
);

// Records a payment already verified on the network: the invoice is paid and the account gets the month. False when the
// invoice or the transaction was recorded before. A suspended account's payment still counts; it stays suspended.
async function recordPayment(invoice: Invoice, txHash: string, now: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockKey(tx, invoice.userId);
    await lockPaymentHash(tx, txHash);
    if (await incomingHashUsed(tx, txHash) || await tx.accountInvoice.findUnique({ where: { txHash }, select: { id: true } })) return false;
    const { facts, graceDays } = await loadAccountBilling(invoice.userId, now, tx);
    const plan = invoice.planKey as PlanKey;
    const { start, end } = nextPeriod(facts, plan, { graceDays }, now);
    const claimed = await tx.accountInvoice.updateMany({ where: { id: invoice.id, paidAt: null }, data: { paidAt: now, txHash, periodStart: start, periodEnd: end } });
    if (claimed.count !== 1) return false;
    const data = { paidPlan: plan, paidThrough: end, nextPlan: null };
    await tx.accountSubscription.upsert({ where: { userId: invoice.userId }, update: data, create: { userId: invoice.userId, ...data } });
    return true;
  });
}

async function settleOpenInvoices(userId: string, destination: string, now: Date): Promise<boolean> {
  const open = await prisma.accountInvoice.findMany({ where: { userId, paidAt: null }, orderBy: { issuedAt: 'asc' } });
  if (open.length === 0) return false;
  const payments = await fetchRecentPayments(destination, { sinceMs: open[0].issuedAt.getTime() });
  let settled = false;
  for (const invoice of open) {
    const match = payments.find((p) => paysInvoice(p, invoice, destination));
    if (match && await recordPayment(invoice, match.transactionHash, now)) settled = true;
  }
  return settled;
}

// The wallet reported a transaction. The hash is only a lookup key: the payment is read from the network and must match
// the invoice. 'pending' when the network does not know it yet.
export async function confirmPayment(userId: string, invoiceId: unknown, txHash: unknown, now: Date): Promise<'paid' | 'pending'> {
  if (typeof invoiceId !== 'string' || invoiceId.length > 64) throw new ApiError(404, 'Invoice not found.');
  if (typeof txHash !== 'string' || !/^[0-9a-f]{64}$/i.test(txHash)) throw new ApiError(400, 'Invalid transaction.');
  const hash = txHash.toLowerCase();
  const invoice = await prisma.accountInvoice.findFirst({ where: { id: invoiceId, userId } });
  if (!invoice) throw new ApiError(404, 'Invoice not found.');
  if (invoice.paidAt) return 'paid';
  const { billingAddress } = await readBillingSettings();
  if (!billingAddress) throw new ApiError(409, 'Plan payments are not set up yet.');
  const payments = await fetchTransactionPayments(hash);
  if (!payments) return 'pending';
  if (!payments.some((p) => p.transactionHash === hash && paysInvoice(p, invoice, billingAddress))) {
    throw new ApiError(409, 'This transaction does not pay this invoice.');
  }
  if (await recordPayment(invoice, hash, now)) return 'paid';
  const after = await prisma.accountInvoice.findUnique({ where: { id: invoice.id }, select: { paidAt: true } });
  if (after?.paidAt) return 'paid';
  throw new ApiError(409, 'This payment was already used.');
}
