import type { PlatformBillingMode, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings, type BillingSettings } from '@/lib/billing/settings';
import { firstStoreOrder } from '@/lib/stores/queries';

export type BillingStatus = 'NOT_REQUIRED' | 'FREE' | 'TRIAL' | 'ACTIVE' | 'GRACE' | 'UNAVAILABLE';

export type StoreBillingFacts = {
  isFirstStore: boolean;
  firstPublishedAt: Date | null;
  freeFirstStoreSince: Date | null;
  trialEndsAt: Date | null;
  paidThrough: Date | null;
};

export type BillingContext = { mode: PlatformBillingMode; requiredSince: Date | null; settings: BillingSettings };

export type StoreBilling = { status: BillingStatus; until: Date | null };

const DAY_MS = 86_400_000;
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
const latest = (dates: Array<Date | null>) =>
  dates.reduce<Date | null>((max, d) => (d && (!max || d > max) ? d : max), null);

// A store's billing status at `now`. `until` is when the current status ends (null when it has no end).
// Every end is exclusive: at `now` equal to paidThrough, a trial end or a grace end, the next status applies.
export function storeBillingStatus(facts: StoreBillingFacts, ctx: BillingContext, now: Date): StoreBilling {
  if (ctx.mode !== 'REQUIRED') return { status: 'NOT_REQUIRED', until: null };
  const { isFirstStore, firstPublishedAt, freeFirstStoreSince, paidThrough } = facts;
  const { requiredSince, settings } = ctx;

  if (paidThrough && now < paidThrough) return { status: 'ACTIVE', until: paidThrough };

  if (isFirstStore && (freeFirstStoreSince || settings.firstStore === 'FREE')) return { status: 'FREE', until: null };

  // Live at the switch: first published strictly before REQUIRED took effect (the free start).
  const liveAtSwitch = !!(requiredSince && firstPublishedAt && firstPublishedAt < requiredSince);
  const trialSetting = isFirstStore && settings.firstStore === 'TRIAL';
  // Only a first store has a trial. Its stored trial end wins; without one, the trial counts from the switch if
  // the store was live then, else from its first publish.
  const trialStart = liveAtSwitch ? requiredSince : firstPublishedAt;
  const trialEnd = !isFirstStore ? null
    : facts.trialEndsAt ?? (trialSetting && trialStart ? addDays(trialStart, settings.trialDays) : null);
  if (trialEnd && now < trialEnd) return { status: 'TRIAL', until: trialEnd };
  // A never-published first store: its trial starts at its first publish, so it may publish.
  if (trialSetting && !trialEnd) return { status: 'TRIAL', until: null };

  // One grace period, from the latest end of a paid period, a trial or (for a store live at the switch) the switch.
  const graceFrom = latest([paidThrough, trialEnd, liveAtSwitch ? requiredSince : null]);
  if (graceFrom) {
    const graceEnd = addDays(graceFrom, settings.graceDays);
    if (now < graceEnd) return { status: 'GRACE', until: graceEnd };
  }
  return { status: 'UNAVAILABLE', until: null };
}

export function canPublish(status: BillingStatus): boolean {
  return status !== 'UNAVAILABLE';
}

// The latest periodEnd of the store's paid invoices: not voided, and unreversed payments cover the price.
async function paidThroughOf(db: Prisma.TransactionClient, storeId: string): Promise<Date | null> {
  const invoices = await db.merchantInvoice.findMany({
    where: { subscription: { storeId }, voidedAt: null },
    select: { priceCents: true, periodEnd: true, payments: { where: { reversedAt: null }, select: { amountCents: true } } },
  });
  const paid = invoices.filter((i) => i.payments.reduce((sum, p) => sum + p.amountCents, 0) >= i.priceCents);
  return latest(paid.map((i) => i.periodEnd));
}

// The mode in effect at `now` and, under REQUIRED, when the current unbroken run of REQUIRED policies began:
// saving another REQUIRED policy does not move it, but REQUIRED → another mode → REQUIRED starts a new run.
// Same rows and order as currentBillingPolicy (not canceled, effective by now, latest first); the first row is
// the current policy.
async function billingMode(db: Prisma.TransactionClient, now: Date) {
  const policies = await db.platformBillingPolicy.findMany({
    where: { canceledAt: null, effectiveAt: { lte: now } },
    orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
    select: { mode: true, effectiveAt: true },
  });
  const mode: PlatformBillingMode = policies[0]?.mode ?? 'OFF';
  if (mode !== 'REQUIRED') return { mode, requiredSince: null };
  let requiredSince = policies[0].effectiveAt;
  for (const policy of policies) {
    if (policy.mode !== 'REQUIRED') break;
    requiredSince = policy.effectiveAt;
  }
  return { mode, requiredSince };
}

// Loads what storeBillingStatus needs for one store and computes it. Pass a transaction to read inside it.
export async function loadStoreBilling(
  storeId: string, now: Date = new Date(), db: Prisma.TransactionClient = prisma,
): Promise<StoreBilling & { facts: StoreBillingFacts }> {
  const store = await db.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { id: true, userId: true, firstPublishedAt: true, freeFirstStoreSince: true, trialEndsAt: true },
  });
  const [first, paidThrough, { mode, requiredSince }, settings] = await Promise.all([
    db.store.findFirst({ where: { userId: store.userId }, orderBy: firstStoreOrder, select: { id: true } }),
    paidThroughOf(db, storeId),
    billingMode(db, now),
    readBillingSettings(db),
  ]);
  const facts: StoreBillingFacts = {
    isFirstStore: first?.id === store.id,
    firstPublishedAt: store.firstPublishedAt,
    freeFirstStoreSince: store.freeFirstStoreSince,
    trialEndsAt: store.trialEndsAt,
    paidThrough,
  };
  return { ...storeBillingStatus(facts, { mode, requiredSince, settings }, now), facts };
}

const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

// An ISO instant whose calendar fields exist: they survive a round trip through Date.UTC unchanged, so
// 2030-02-30 or 24:00 is refused rather than rolled over.
function parseInstant(value: string): Date | null {
  const match = ISO_INSTANT.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s = '0', oh = '0', om = '0'] = match;
  const fields = [y, mo, d, h, mi, s].map(Number);
  const utc = new Date(Date.UTC(fields[0], fields[1] - 1, fields[2], fields[3], fields[4], fields[5]));
  const roundTrip = [utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(), utc.getUTCHours(), utc.getUTCMinutes(), utc.getUTCSeconds()];
  if (roundTrip.some((n, i) => n !== fields[i]) || Number(oh) > 23 || Number(om) > 59) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// The request's notion of now. Browser tests set E2E_CLOCK=1 and send `x-sorocart-test-now` (an ISO instant)
// to move the clock; anywhere else, or with a missing or invalid header, it is the real time.
export function nowForRequest(request?: Request): Date {
  if (process.env.E2E_CLOCK === '1' && request) {
    const value = request.headers.get('x-sorocart-test-now');
    const date = value ? parseInstant(value) : null;
    if (date) return date;
  }
  return new Date();
}
