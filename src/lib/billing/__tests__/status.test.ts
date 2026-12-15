/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings } from '@/lib/billing/settings';
import { loadAccountBilling, loadStoreBilling, nowForRequest } from '@/lib/billing/status';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  store: { findUniqueOrThrow: jest.fn() }, accountSubscription: { findUnique: jest.fn() }, platformBillingPolicy: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/billing/settings', () => ({ readBillingSettings: jest.fn() }));

const db = jest.mocked(prisma, { shallow: false });
const NOW = new Date('2030-01-10T00:00:00.000Z');
const row = { userId: 'u1', trialEndsAt: null, paidPlan: 'PREMIUM', paidThrough: new Date('2030-01-08T00:00:00.000Z'), nextPlan: null, suspendedAt: null, suspendedReason: null, updatedAt: NOW };

beforeEach(() => {
  jest.resetAllMocks();
  db.platformBillingPolicy.findFirst.mockResolvedValue({ mode: 'REQUIRED' } as never);
  db.accountSubscription.findUnique.mockResolvedValue(null);
  jest.mocked(readBillingSettings).mockResolvedValue({ storeLimit: 1, trialDays: 14, graceDays: 7, billingAddress: null });
});

describe('loadAccountBilling', () => {
  test('an account without a row is on Free', async () => {
    expect(await loadAccountBilling('u1', NOW)).toMatchObject({ status: 'FREE', plan: 'FREE', required: true });
    expect(db.platformBillingPolicy.findFirst).toHaveBeenCalledWith({
      where: { canceledAt: null, effectiveAt: { lte: NOW } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }], select: { mode: true },
    });
  });

  test("uses the admin's grace days", async () => {
    db.accountSubscription.findUnique.mockResolvedValue(row);
    expect(await loadAccountBilling('u1', NOW)).toMatchObject({ status: 'GRACE', plan: 'PREMIUM', until: new Date('2030-01-15T00:00:00.000Z') });
    jest.mocked(readBillingSettings).mockResolvedValue({ storeLimit: 1, trialDays: 14, graceDays: 1, billingAddress: null });
    expect((await loadAccountBilling('u1', NOW)).status).toBe('UNAVAILABLE');
  });

  test('outside the required mode the settings are not read, and suspension still holds', async () => {
    db.platformBillingPolicy.findFirst.mockResolvedValue({ mode: 'COMMISSION' } as never);
    expect((await loadAccountBilling('u1', NOW)).status).toBe('NOT_REQUIRED');
    db.accountSubscription.findUnique.mockResolvedValue({ ...row, suspendedAt: NOW });
    expect((await loadAccountBilling('u1', NOW)).status).toBe('SUSPENDED');
    expect(readBillingSettings).not.toHaveBeenCalled();
  });
});

test("a store has its owner account's status", async () => {
  db.store.findUniqueOrThrow.mockResolvedValue({ userId: 'u1' } as never);
  expect(await loadStoreBilling('s1', NOW)).toEqual({ status: 'FREE', until: null, plan: 'FREE' });
  expect(db.accountSubscription.findUnique).toHaveBeenCalledWith({ where: { userId: 'u1' } });
});

describe('nowForRequest', () => {
  const header = (value: string) => new Request('http://localhost/', { headers: { 'x-sorocart-test-now': value } });
  let saved: string | undefined;
  beforeEach(() => { saved = process.env.E2E_CLOCK; delete process.env.E2E_CLOCK; });
  afterEach(() => {
    if (saved === undefined) delete process.env.E2E_CLOCK;
    else process.env.E2E_CLOCK = saved;
  });

  it('returns the real time without a request', () => {
    const before = Date.now();
    const now = nowForRequest().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });

  it('ignores the header unless E2E_CLOCK=1', () => {
    expect(nowForRequest(header('2030-01-01T00:00:00.000Z')).getFullYear()).not.toBe(2030);
    process.env.E2E_CLOCK = 'true';
    expect(nowForRequest(header('2030-01-01T00:00:00.000Z')).getFullYear()).not.toBe(2030);
  });

  it('honours a valid ISO header when E2E_CLOCK=1', () => {
    process.env.E2E_CLOCK = '1';
    expect(nowForRequest(header('2030-01-01T00:00:00.000Z')).toISOString()).toBe('2030-01-01T00:00:00.000Z');
  });

  it('honours an ISO header with an offset', () => {
    process.env.E2E_CLOCK = '1';
    expect(nowForRequest(header('2030-01-01T02:00+02:00')).toISOString()).toBe('2030-01-01T00:00:00.000Z');
  });

  it.each(['garbage', '2030-13-45T00:00:00Z', '2030-02-30T00:00Z', '2030-04-31T00:00:00Z', '2030-01-01T24:00Z', '2030-01-01T00:00+25:00', '1893456000000', ''])('falls back to the real time for %p', (value) => {
    process.env.E2E_CLOCK = '1';
    const before = Date.now();
    expect(nowForRequest(header(value)).getTime()).toBeGreaterThanOrEqual(before);
  });
});
