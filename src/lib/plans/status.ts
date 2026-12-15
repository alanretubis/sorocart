import { TRIAL_PLAN, type PlanKey, type PlanLimits } from '@/lib/plans/catalog';

export type AccountStatus = 'NOT_REQUIRED' | 'FREE' | 'TRIAL' | 'ACTIVE' | 'GRACE' | 'UNAVAILABLE' | 'SUSPENDED';

export type AccountFacts = {
  suspendedAt: Date | null;
  trialEndsAt: Date | null;
  // The paid plan and the end of its paid period; null once the account has moved to Free.
  paidPlan: PlanKey | null;
  paidThrough: Date | null;
  // A downgrade or cancellation chosen for the end of the paid period.
  nextPlan: PlanKey | null;
};

// `plan` is the plan whose limits apply; null when no limits do (billing not required).
export type AccountBilling = { status: AccountStatus; until: Date | null; plan: PlanKey | null };

const DAY_MS = 86_400_000;

// An account's status at `now`. Every end is exclusive: at `now` equal to an end, the next status applies.
export function accountStatus(facts: AccountFacts, ctx: { required: boolean; graceDays: number }, now: Date): AccountBilling {
  const billing = billingStatus(facts, ctx, now);
  // Suspension holds in every billing mode.
  return facts.suspendedAt ? { ...billing, status: 'SUSPENDED', until: null } : billing;
}

function billingStatus(facts: AccountFacts, ctx: { required: boolean; graceDays: number }, now: Date): AccountBilling {
  if (!ctx.required) return { status: 'NOT_REQUIRED', until: null, plan: null };
  const { paidPlan, paidThrough, nextPlan, trialEndsAt } = facts;
  if (paidPlan && paidThrough && now < paidThrough) return { status: 'ACTIVE', until: paidThrough, plan: paidPlan };
  if (trialEndsAt && now < trialEndsAt) return { status: 'TRIAL', until: trialEndsAt, plan: TRIAL_PLAN };
  // Never paid, or canceled: the account is on Free once the paid period is over, with nothing past due.
  if (!paidPlan || !paidThrough || nextPlan === 'FREE') return { status: 'FREE', until: null, plan: 'FREE' };
  // A downgrade to a cheaper paid plan applies from the period's end, and that plan is what is now due.
  const plan = nextPlan ?? paidPlan;
  const graceEnd = new Date(paidThrough.getTime() + ctx.graceDays * DAY_MS);
  if (now < graceEnd) return { status: 'GRACE', until: graceEnd, plan };
  return { status: 'UNAVAILABLE', until: null, plan };
}

// Whether the account's stores are live and can publish.
export const storesLive = (status: AccountStatus): boolean => status !== 'UNAVAILABLE' && status !== 'SUSPENDED';

// The period a payment made at `now` buys. Renewing before the end or during grace continues from the old end. An
// upgrade, a payment after the stores closed, and a new plan after a cancellation start at the payment.
export function nextPeriod(facts: AccountFacts, plan: PlanKey, ctx: { graceDays: number }, now: Date): { start: Date; end: Date } {
  const { paidPlan, paidThrough, nextPlan } = facts;
  const start = paidThrough && renews() ? paidThrough : now;
  return { start, end: addMonth(start) };

  function renews(): boolean {
    if (!paidThrough || now.getTime() >= paidThrough.getTime() + ctx.graceDays * DAY_MS) return false;
    if (now < paidThrough) return plan === paidPlan;
    return nextPlan !== 'FREE' && (plan === paidPlan || plan === nextPlan);
  }
}

// One calendar month later in UTC; the last day of a shorter month when the day does not exist there.
export function addMonth(date: Date): Date {
  const end = new Date(date);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const days = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(date.getUTCDate(), days));
  return end;
}

export type AccountUsage = { stores: number; products: number; ordersPerMonth: number; storageMb: number };

// What keeps the account from moving down to a plan. Orders are left out: they reset every month.
export function overLimits(usage: AccountUsage, limits: PlanLimits): Array<'stores' | 'products' | 'storageMb'> {
  return (['stores', 'products', 'storageMb'] as const).filter((key) => usage[key] > limits[key]);
}
