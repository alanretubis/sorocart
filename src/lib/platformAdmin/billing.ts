import { Prisma } from '@prisma/client';
import { StrKey } from '@stellar/stellar-sdk';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { decide } from '@/lib/escrow/held';
import { readBillingSettings } from '@/lib/billing/settings';
import { currentBillingPolicy, openSubscription, scheduledBillingPolicy } from './dashboard';
import { nextRenewal } from './calendar';

type Input = Record<string, unknown>;

export function text(value: unknown, max: number, label: string): string {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result || result.length > max) throw new ApiError(400, `${label} is required and must be at most ${max} characters.`);
  return result;
}

function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const option = options.find((candidate) => candidate === value);
  if (!option) throw new ApiError(400, `Choose a valid ${label}.`);
  return option;
}

function amount(value: unknown, max: number, label: string): number {
  if (typeof value !== 'string' || !/^\d{1,7}(\.\d{1,2})?$/.test(value)) {
    throw new ApiError(400, `Enter ${label} with up to two decimal places.`);
  }
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (cents < 1 || cents > max) throw new ApiError(400, `Enter ${label} between 0.01 and ${max / 100}.`);
  return cents;
}

function wholeNumber(value: unknown, min: number, max: number, label: string): number {
  const number = typeof value === 'string' && /^\d{1,4}$/.test(value) ? Number(value) : NaN;
  if (!(number >= min && number <= max)) throw new ApiError(400, `Enter ${label} between ${min} and ${max}.`);
  return number;
}

export function date(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(400, `Choose a valid ${label}.`);
  }
  const result = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(result.getTime()) || !result.toISOString().startsWith(value)) {
    throw new ApiError(400, `Choose a valid ${label}.`);
  }
  return result;
}

// The store an admin billing write is for. Every store-scoped admin action names it by `storeId`; a wallet alone
// is never enough, because one wallet can own several stores.
export async function adminStore<S extends Prisma.StoreSelect>(
  tx: Prisma.TransactionClient, input: Input, select: S,
): Promise<Prisma.StoreGetPayload<{ select: S }>> {
  const raw = input.storeId;
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 100) throw new ApiError(400, 'Choose a store.');
  const store = await tx.store.findUnique({ where: { id: raw.trim() }, select });
  if (!store) throw new ApiError(404, 'Store not found.');
  return store;
}

const idOnly = { id: true } as const;

export async function retrySerializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034' || attempt === 2) throw error;
    }
  }
}

async function requireSubscriptionMode(tx: Prisma.TransactionClient, now: Date) {
  const [current, scheduled] = await Promise.all([currentBillingPolicy(tx, now), scheduledBillingPolicy(tx, now)]);
  if (current?.mode !== 'SUBSCRIPTIONS' || scheduled?.mode === 'COMMISSION') {
    throw new ApiError(409, 'Enable subscriptions before activating a merchant subscription.');
  }
}

export async function createSubscription(
  tx: Prisma.TransactionClient,
  actor: string,
  reason: string,
  storeId: string,
  plan: { id: string; name: string; priceCents: number; cadence: 'MONTHLY' | 'YEARLY' },
  startsAt: Date,
  renewsAt: Date,
) {
  const existing = await tx.merchantSubscription.findFirst({ where: { storeId, ...openSubscription }, select: { id: true } });
  if (existing) throw new ApiError(409, 'This store already has an active or paused subscription.');
  const { id: planId, name: planName, priceCents, cadence } = plan;
  const record = await tx.merchantSubscription.create({
    data: { storeId, planId, planName, priceCents, cadence, startsAt, renewsAt },
  });
  await tx.platformAdminAudit.create({ data: {
    actor, action: 'Merchant subscription created', targetId: record.id, reason,
    details: { storeId, planId, planName, priceCents, cadence, renewsAt: renewsAt.toISOString() },
  } });
  return { id: record.id };
}

export async function changeBilling(actor: string, input: Input) {
  const reason = text(input.reason, 300, 'A reason');
  return retrySerializable(async (tx) => {
    const now = new Date();
    const audit = (action: string, targetId: string, details: Prisma.InputJsonObject) =>
      tx.platformAdminAudit.create({ data: { actor, action, targetId, reason, details } });

    switch (input.action) {
      case 'savePolicy': {
        const mode = choice(input.mode, ['OFF', 'SUBSCRIPTIONS', 'COMMISSION', 'REQUIRED'] as const, 'billing mode');
        const commissionBps = mode === 'COMMISSION' ? amount(input.commission, 10_000, 'a commission percent') : null;
        const effectiveAt = input.effectiveDate === '' ? now : date(input.effectiveDate, 'effective date');
        if (effectiveAt < now) throw new ApiError(400, 'Choose a future date or leave it blank to apply immediately.');
        if (await scheduledBillingPolicy(tx, now)) throw new ApiError(409, 'Cancel the scheduled change before saving another.');
        if (mode === 'COMMISSION' && await tx.merchantSubscription.findFirst({ where: openSubscription, select: { id: true } })) {
          throw new ApiError(409, 'End active and paused subscriptions before switching to commissions.');
        }
        const prior = await currentBillingPolicy(tx, now);
        const policy = await tx.platformBillingPolicy.create({ data: { mode, commissionBps, effectiveAt } });
        await audit('Billing mode saved', policy.id, {
          previousMode: prior?.mode ?? 'OFF', previousCommissionBps: prior?.commissionBps ?? null,
          mode, commissionBps, effectiveAt: effectiveAt.toISOString(),
        });
        return { id: policy.id };
      }
      case 'saveBillingSettings': {
        const trialDays = wholeNumber(input.trialDays, 1, 90, 'trial days');
        const graceDays = wholeNumber(input.graceDays, 0, 60, 'grace days');
        const raw = typeof input.billingAddress === 'string' ? input.billingAddress.trim() : '';
        if (raw && !StrKey.isValidEd25519PublicKey(raw)) throw new ApiError(400, 'Enter a Stellar public address, starting with G.');
        const before = await readBillingSettings(tx);
        const after = { trialDays, graceDays, billingAddress: raw || null };
        await tx.platformBillingSettings.update({ where: { id: 'default' }, data: after });
        await audit('Billing settings saved', 'default', {
          before: { trialDays: before.trialDays, graceDays: before.graceDays, billingAddress: before.billingAddress }, after,
        });
        return { id: 'default' };
      }
      case 'setSuspension': {
        // Every store of the account closes or reopens, so the admin acts on the account behind the store named.
        const { userId } = await adminStore(tx, input, { userId: true });
        const suspend = input.suspended === 'true';
        if (!suspend && input.suspended !== 'false') throw new ApiError(400, 'Choose to suspend or restore the account.');
        const owner = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, platformAdmin: { select: { userId: true } } } });
        if (suspend && owner.platformAdmin) throw new ApiError(409, 'This is a platform admin account. Remove its admin access first.');
        const row = await tx.accountSubscription.findUnique({ where: { userId }, select: { suspendedAt: true } });
        if (!!row?.suspendedAt === suspend) throw new ApiError(409, suspend ? 'This account is already suspended.' : 'This account is not suspended.');
        const data = { suspendedAt: suspend ? now : null, suspendedReason: suspend ? reason : null };
        await tx.accountSubscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });
        await audit(suspend ? 'Account suspended' : 'Account restored', userId, {});
        return { id: userId };
      }
      case 'decideHeldPayment': {
        const id = text(input.id, 100, 'An order');
        const intent = choice(input.decision, ['RELEASE', 'REFUND'] as const, 'decision');
        if (!(await decide(tx, id, intent))) throw new ApiError(409, 'This payment is no longer waiting for a decision.');
        await audit(intent === 'RELEASE' ? 'Held payment sent to the store' : 'Held payment refunded', id, {});
        return { id };
      }
      case 'cancelPolicy': {
        const id = text(input.id, 100, 'A policy');
        const changed = await tx.platformBillingPolicy.updateMany({
          where: { id, effectiveAt: { gt: now }, canceledAt: null }, data: { canceledAt: now },
        });
        if (changed.count !== 1) throw new ApiError(409, 'This billing change is no longer scheduled.');
        await audit('Scheduled billing change canceled', id, {});
        return { id };
      }
      case 'savePlan': {
        const name = text(input.name, 80, 'A plan name');
        const priceCents = amount(input.price, 10_000_000, 'a plan price in USD');
        const cadence = choice(input.cadence, ['MONTHLY', 'YEARLY'] as const, 'renewal interval');
        const data = { name, priceCents, cadence };
        const id = typeof input.id === 'string' && input.id ? text(input.id, 100, 'A plan') : null;
        const prior = id ? await tx.merchantBillingPlan.findUnique({ where: { id } }) : null;
        if (id && (!prior || prior.archivedAt)) throw new ApiError(409, 'Choose a current billing plan to edit.');
        const plan = prior
          ? await tx.merchantBillingPlan.update({ where: { id: prior.id }, data })
          : await tx.merchantBillingPlan.create({ data });
        await audit(prior ? 'Plan updated' : 'Plan created', plan.id, {
          ...data,
          ...(prior && { previousName: prior.name, previousPriceCents: prior.priceCents, previousCadence: prior.cadence }),
        });
        return { id: plan.id };
      }
      case 'archivePlan': {
        const id = text(input.id, 100, 'A plan');
        const changed = await tx.merchantBillingPlan.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: now } });
        if (changed.count !== 1) throw new ApiError(409, 'This plan has already been archived or removed.');
        await audit('Plan archived', id, {});
        return { id };
      }
      case 'saveSubscription': {
        const store = await adminStore(tx, input, idOnly);
        const planId = text(input.planId, 100, 'A plan');
        const renewsAt = date(input.renewalDate, 'renewal date');
        if (renewsAt <= now) throw new ApiError(400, 'Choose a future renewal date.');
        await requireSubscriptionMode(tx, now);
        const plan = await tx.merchantBillingPlan.findUnique({ where: { id: planId } });
        if (!plan || plan.archivedAt) throw new ApiError(404, 'Choose a current plan.');
        return createSubscription(tx, actor, reason, store.id, plan, now, renewsAt);
      }
      case 'updateSubscription': {
        const store = await adminStore(tx, input, idOnly);
        const id = text(input.id, 100, 'A subscription');
        const status = choice(input.status, ['ACTIVE', 'PAUSED', 'CANCELED'] as const, 'subscription status');
        const prior = await tx.merchantSubscription.findFirst({ where: { id, storeId: store.id } });
        if (!prior || prior.status === 'CANCELED') throw new ApiError(409, 'Canceled subscriptions stay in billing history.');
        if (status === 'ACTIVE' && prior.status !== 'ACTIVE') await requireSubscriptionMode(tx, now);
        const renewsAt = input.renewalDate === '' ? prior.renewsAt : date(input.renewalDate, 'renewal date');
        if (input.renewalDate !== '' && renewsAt <= now) throw new ApiError(400, 'Choose a future renewal date.');
        if (status === 'ACTIVE' && renewsAt <= now) throw new ApiError(400, 'Choose a future renewal date before activating this subscription.');
        await tx.merchantSubscription.update({
          where: { id }, data: { status, renewsAt, endedAt: status === 'CANCELED' ? now : null },
        });
        await audit('Merchant subscription updated', id, {
          storeId: prior.storeId, previousStatus: prior.status, status,
          previousRenewal: prior.renewsAt.toISOString(), renewsAt: renewsAt.toISOString(),
        });
        return { id };
      }
      case 'issueInvoice': {
        const store = await adminStore(tx, input, idOnly);
        const subscriptionId = text(input.id, 100, 'A subscription');
        const periodStart = date(input.periodStart, 'period start date');
        const [record, policy] = await Promise.all([
          tx.merchantSubscription.findFirst({ where: { id: subscriptionId, storeId: store.id } }),
          currentBillingPolicy(tx, now),
        ]);
        if (!record || record.status !== 'ACTIVE' || policy?.mode !== 'SUBSCRIPTIONS') {
          throw new ApiError(409, 'An active subscription in subscription billing mode is required.');
        }
        const startDay = new Date(record.startsAt);
        startDay.setUTCHours(0, 0, 0, 0);
        const periodEnd = nextRenewal(periodStart, record.cadence);
        if (periodStart < startDay || periodEnd > record.renewsAt) {
          throw new ApiError(400, 'Choose dates within the subscription’s recorded term.');
        }
        const overlap = await tx.merchantInvoice.findFirst({
          where: { subscriptionId, voidedAt: null, periodStart: { lt: periodEnd }, periodEnd: { gt: periodStart } },
          select: { id: true },
        });
        if (overlap) throw new ApiError(409, 'An issued invoice already covers part of this period.');
        const { planName, priceCents, cadence } = record;
        const invoice = await tx.merchantInvoice.create({
          data: { subscriptionId, planName, priceCents, cadence, periodStart, periodEnd, issuedAt: now },
        });
        await audit('Merchant invoice issued', invoice.id, {
          storeId: record.storeId, subscriptionId, priceCents,
          periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(),
        });
        return { id: invoice.id };
      }
      case 'voidInvoice': {
        const store = await adminStore(tx, input, idOnly);
        const id = text(input.id, 100, 'An invoice');
        const scoped = { invoiceId: id, reversedAt: null, invoice: { subscription: { storeId: store.id } } };
        if (await tx.merchantInvoicePayment.findFirst({ where: scoped, select: { id: true } })) {
          throw new ApiError(409, 'Reverse the recorded payments before voiding this invoice.');
        }
        const changed = await tx.merchantInvoice.updateMany({
          where: { id, voidedAt: null, subscription: { storeId: store.id } }, data: { voidedAt: now },
        });
        if (changed.count !== 1) throw new ApiError(409, 'This invoice has already been voided or could not be found.');
        await audit('Merchant invoice voided', id, { storeId: store.id, voidedAt: now.toISOString() });
        return { id };
      }
      case 'recordInvoicePayment': {
        const store = await adminStore(tx, input, idOnly);
        const invoiceId = text(input.id, 100, 'An invoice');
        const amountCents = amount(input.amount, 10_000_000, 'a payment amount in USD');
        const reference = text(input.reference, 120, 'A payment reference');
        const receivedOn = date(input.receivedOn, 'payment received date');
        if (receivedOn > now) throw new ApiError(400, 'Choose a payment date on or before today.');
        const invoice = await tx.merchantInvoice.findFirst({
          where: { id: invoiceId, subscription: { storeId: store.id } },
          include: { payments: { where: { reversedAt: null }, select: { amountCents: true, reference: true } } },
        });
        if (!invoice || invoice.voidedAt) throw new ApiError(409, 'Choose an issued invoice to record a payment.');
        const paidCents = invoice.payments.reduce((total, payment) => total + payment.amountCents, 0);
        if (amountCents > invoice.priceCents - paidCents) throw new ApiError(409, 'The payment exceeds the invoice balance.');
        if (invoice.payments.some((payment) => payment.reference === reference)) {
          throw new ApiError(409, 'This payment reference is already recorded for the invoice.');
        }
        const payment = await tx.merchantInvoicePayment.create({ data: { invoiceId, amountCents, reference, receivedOn } });
        await audit('Invoice payment recorded', payment.id, {
          storeId: store.id, invoiceId, amountCents, reference, receivedOn: receivedOn.toISOString(), balanceCents: invoice.priceCents - paidCents - amountCents,
        });
        return { id: payment.id };
      }
      case 'reverseInvoicePayment': {
        const store = await adminStore(tx, input, idOnly);
        const id = text(input.id, 100, 'A payment');
        const payment = await tx.merchantInvoicePayment.findFirst({
          where: { id, invoice: { subscription: { storeId: store.id } } }, select: { invoiceId: true, amountCents: true, reversedAt: true },
        });
        if (!payment || payment.reversedAt) throw new ApiError(409, 'This payment was already reversed or could not be found.');
        await tx.merchantInvoicePayment.update({ where: { id }, data: { reversedAt: now } });
        await audit('Invoice payment reversed', id, { storeId: store.id, invoiceId: payment.invoiceId, amountCents: payment.amountCents });
        return { id };
      }
      default:
        throw new ApiError(400, 'Choose a billing action.');
    }
  });
}
