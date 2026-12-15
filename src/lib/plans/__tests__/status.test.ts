import { PLAN_SEED } from '@/lib/plans/catalog';
import { accountStatus, addMonth, nextPeriod, overLimits, storesLive, type AccountFacts } from '@/lib/plans/status';

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const facts = (over: Partial<AccountFacts> = {}): AccountFacts =>
  ({ suspendedAt: null, trialEndsAt: null, paidPlan: null, paidThrough: null, nextPlan: null, ...over });
const ctx = { required: true, graceDays: 7 };
const paid = facts({ paidPlan: 'PREMIUM', paidThrough: at('2027-01-10') });

test('outside the required mode no limits apply', () => {
  expect(accountStatus(paid, { ...ctx, required: false }, at('2027-06-01'))).toEqual({ status: 'NOT_REQUIRED', until: null, plan: null });
});

test('an account that never paid is on Free', () => {
  expect(accountStatus(facts(), ctx, at('2027-01-01'))).toEqual({ status: 'FREE', until: null, plan: 'FREE' });
});

test('a trial gives Standard and returns to Free at its end', () => {
  const trial = facts({ trialEndsAt: at('2027-01-15') });
  expect(accountStatus(trial, ctx, at('2027-01-14'))).toEqual({ status: 'TRIAL', until: at('2027-01-15'), plan: 'STANDARD' });
  expect(accountStatus(trial, ctx, at('2027-01-15')).status).toBe('FREE');
});

test('active, then grace, then unavailable, each end exclusive', () => {
  expect(accountStatus(paid, ctx, at('2027-01-09'))).toEqual({ status: 'ACTIVE', until: at('2027-01-10'), plan: 'PREMIUM' });
  expect(accountStatus(paid, ctx, at('2027-01-10'))).toEqual({ status: 'GRACE', until: at('2027-01-17'), plan: 'PREMIUM' });
  expect(accountStatus(paid, ctx, at('2027-01-17'))).toEqual({ status: 'UNAVAILABLE', until: null, plan: 'PREMIUM' });
});

test('a canceled plan ends on Free with no grace or closure', () => {
  const canceled = { ...paid, nextPlan: 'FREE' as const };
  expect(accountStatus(canceled, ctx, at('2027-01-09')).plan).toBe('PREMIUM');
  expect(accountStatus(canceled, ctx, at('2027-02-20'))).toEqual({ status: 'FREE', until: null, plan: 'FREE' });
});

test('a downgrade applies its limits from the end of the paid period', () => {
  const down = { ...paid, nextPlan: 'STANDARD' as const };
  expect(accountStatus(down, ctx, at('2027-01-09')).plan).toBe('PREMIUM');
  expect(accountStatus(down, ctx, at('2027-01-10'))).toMatchObject({ status: 'GRACE', plan: 'STANDARD' });
});

test('suspension closes the stores in every mode', () => {
  const suspended = { ...paid, suspendedAt: at('2027-01-01') };
  for (const required of [true, false]) {
    const { status } = accountStatus(suspended, { ...ctx, required }, at('2027-01-05'));
    expect(status).toBe('SUSPENDED');
    expect(storesLive(status)).toBe(false);
  }
});

test('renewing continues from the old end until grace is over; an upgrade or a late payment starts now', () => {
  expect(nextPeriod(paid, 'PREMIUM', ctx, at('2027-01-05'))).toEqual({ start: at('2027-01-10'), end: at('2027-02-10') });
  expect(nextPeriod(paid, 'PREMIUM', ctx, at('2027-01-16')).start).toEqual(at('2027-01-10'));
  expect(nextPeriod(paid, 'PREMIUM', ctx, at('2027-01-17')).start).toEqual(at('2027-01-17'));
  const standard = facts({ paidPlan: 'STANDARD', paidThrough: at('2027-01-10') });
  expect(nextPeriod(standard, 'PREMIUM', ctx, at('2027-01-05')).start).toEqual(at('2027-01-05'));
});

test('a chosen downgrade renews from the old end; a plan bought after a cancellation starts now', () => {
  const down = { ...paid, nextPlan: 'STANDARD' as const };
  expect(nextPeriod(down, 'STANDARD', ctx, at('2027-01-12')).start).toEqual(at('2027-01-10'));
  const canceled = { ...paid, nextPlan: 'FREE' as const };
  expect(nextPeriod(canceled, 'PREMIUM', ctx, at('2027-01-05')).start).toEqual(at('2027-01-10'));
  expect(nextPeriod(canceled, 'PREMIUM', ctx, at('2027-01-12')).start).toEqual(at('2027-01-12'));
});

test('a month from January 31 ends on the last day of February', () => {
  expect(addMonth(at('2027-01-31'))).toEqual(at('2027-02-28'));
  expect(addMonth(at('2027-12-15'))).toEqual(at('2028-01-15'));
});

test('usage equal to a limit fits; orders do not block a downgrade', () => {
  const free = PLAN_SEED[0].limits;
  expect(overLimits({ stores: 1, products: 10, ordersPerMonth: 900, storageMb: 100 }, free)).toEqual([]);
  expect(overLimits({ stores: 2, products: 11, ordersPerMonth: 0, storageMb: 0 }, free)).toEqual(['stores', 'products']);
});
