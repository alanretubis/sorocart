import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings } from '@/lib/billing/settings';
import { isPlanKey } from '@/lib/plans/catalog';
import { accountStatus, storesLive, type AccountBilling, type AccountFacts, type AccountStatus } from '@/lib/plans/status';

export type BillingStatus = AccountStatus;

export const canPublish = storesLive;

const NO_PLAN: AccountFacts = { suspendedAt: null, trialEndsAt: null, paidPlan: null, paidThrough: null, nextPlan: null };
const planKey = (value: string | null) => (isPlanKey(value) ? value : null);

// Whether the policy in effect at `now` is REQUIRED: the same rows and order as currentBillingPolicy.
export async function billingRequiredAt(now: Date, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const policy = await db.platformBillingPolicy.findFirst({
    where: { canceledAt: null, effectiveAt: { lte: now } },
    orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
    select: { mode: true },
  });
  return policy?.mode === 'REQUIRED';
}

// An owner account's plan status at `now`. Pass a transaction to read inside it.
export async function loadAccountBilling(
  userId: string, now: Date = new Date(), db: Prisma.TransactionClient = prisma,
): Promise<AccountBilling & { facts: AccountFacts; required: boolean; graceDays: number }> {
  const [row, required] = await Promise.all([db.accountSubscription.findUnique({ where: { userId } }), billingRequiredAt(now, db)]);
  const facts: AccountFacts = row
    ? { suspendedAt: row.suspendedAt, trialEndsAt: row.trialEndsAt, paidPlan: planKey(row.paidPlan), paidThrough: row.paidThrough, nextPlan: planKey(row.nextPlan) }
    : NO_PLAN;
  // Outside REQUIRED the settings are not needed, so stores keep one small read more than before.
  const graceDays = required ? (await readBillingSettings(db)).graceDays : 0;
  return { ...accountStatus(facts, { required, graceDays }, now), facts, required, graceDays };
}

// A store has the status of its owner's account.
export async function loadStoreBilling(
  storeId: string, now: Date = new Date(), db: Prisma.TransactionClient = prisma,
): Promise<AccountBilling> {
  const { userId } = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { userId: true } });
  const { status, until, plan } = await loadAccountBilling(userId, now, db);
  return { status, until, plan };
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
export function nowForRequest(request?: { headers: Pick<Headers, 'get'> }): Date {
  if (process.env.E2E_CLOCK === '1' && request) {
    const value = request.headers.get('x-sorocart-test-now');
    const date = value ? parseInstant(value) : null;
    if (date) return date;
  }
  return new Date();
}
