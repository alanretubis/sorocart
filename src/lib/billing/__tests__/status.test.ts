/** @jest-environment node */
import type { PlatformBillingMode, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings, type BillingSettings } from '@/lib/billing/settings';
import {
  canPublish, loadStoreBilling, nowForRequest, storeBillingStatus, type BillingStatus, type StoreBillingFacts,
} from '@/lib/billing/status';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    store: { findUniqueOrThrow: jest.fn(), findFirst: jest.fn() },
    merchantInvoice: { findMany: jest.fn() },
    platformBillingPolicy: { findMany: jest.fn() },
  },
}));
jest.mock('@/lib/billing/settings', () => ({ readBillingSettings: jest.fn() }));

const DAY = 86_400_000;
const T0 = new Date('2027-01-01T00:00:00.000Z'); // REQUIRED takes effect
const at = (days: number) => new Date(T0.getTime() + days * DAY);

const settings = (firstStore: 'FREE' | 'TRIAL'): BillingSettings => ({
  storeLimit: 3, firstStore, trialDays: 14, graceDays: 7, billingAddress: null,
});
const ctx = (firstStore: 'FREE' | 'TRIAL', mode: PlatformBillingMode = 'REQUIRED') => ({
  mode, requiredSince: mode === 'REQUIRED' ? T0 : null, settings: settings(firstStore),
});
const facts = (over: Partial<StoreBillingFacts> = {}): StoreBillingFacts => ({
  isFirstStore: false, firstPublishedAt: null, freeFirstStoreSince: null, trialEndsAt: null, paidThrough: null, ...over,
});

type Row = [name: string, f: StoreBillingFacts, c: ReturnType<typeof ctx>, now: Date, status: BillingStatus, until: Date | null];

const rows: Row[] = [
  // Mode not REQUIRED
  ['OFF → NOT_REQUIRED', facts({ isFirstStore: true }), ctx('FREE', 'OFF'), at(1), 'NOT_REQUIRED', null],
  ['SUBSCRIPTIONS, unpaid non-first → NOT_REQUIRED', facts(), ctx('TRIAL', 'SUBSCRIPTIONS'), at(100), 'NOT_REQUIRED', null],
  ['COMMISSION, lapsed trial → NOT_REQUIRED', facts({ isFirstStore: true, trialEndsAt: at(-30) }), ctx('TRIAL', 'COMMISSION'), at(100), 'NOT_REQUIRED', null],
  // FREE
  ['first store + FREE → FREE', facts({ isFirstStore: true, firstPublishedAt: at(5) }), ctx('FREE'), at(400), 'FREE', null],
  ['first store + FREE, never published → FREE', facts({ isFirstStore: true }), ctx('FREE'), at(1), 'FREE', null],
  ['freeFirstStoreSince + TRIAL → FREE', facts({ isFirstStore: true, firstPublishedAt: at(-10), freeFirstStoreSince: at(3) }), ctx('TRIAL'), at(400), 'FREE', null],
  ['FREE setting beats a stored trial', facts({ isFirstStore: true, trialEndsAt: at(5) }), ctx('FREE'), at(100), 'FREE', null],
  // TRIAL
  ['first store, TRIAL, now < trialEndsAt → TRIAL', facts({ isFirstStore: true, firstPublishedAt: at(2), trialEndsAt: at(16) }), ctx('TRIAL'), at(10), 'TRIAL', at(16)],
  ['trial ended, within grace → GRACE', facts({ isFirstStore: true, firstPublishedAt: at(2), trialEndsAt: at(16) }), ctx('TRIAL'), at(20), 'GRACE', at(23)],
  ['trial ended, after grace → UNAVAILABLE', facts({ isFirstStore: true, firstPublishedAt: at(2), trialEndsAt: at(16) }), ctx('TRIAL'), at(30), 'UNAVAILABLE', null],
  ['first store live before switch, TRIAL, no trialEndsAt → TRIAL until switch + trialDays', facts({ isFirstStore: true, firstPublishedAt: at(-50) }), ctx('TRIAL'), at(5), 'TRIAL', at(14)],
  ['…then GRACE until switch + trialDays + graceDays', facts({ isFirstStore: true, firstPublishedAt: at(-50) }), ctx('TRIAL'), at(15), 'GRACE', at(21)],
  ['…then UNAVAILABLE', facts({ isFirstStore: true, firstPublishedAt: at(-50) }), ctx('TRIAL'), at(22), 'UNAVAILABLE', null],
  ['first store, TRIAL, never published → TRIAL with no end yet (can publish)', facts({ isFirstStore: true }), ctx('TRIAL'), at(100), 'TRIAL', null],
  ['first store published after switch, no trialEndsAt → TRIAL until firstPublishedAt + trialDays', facts({ isFirstStore: true, firstPublishedAt: at(2) }), ctx('TRIAL'), at(10), 'TRIAL', at(16)],
  ['…then GRACE until derived trial end + graceDays', facts({ isFirstStore: true, firstPublishedAt: at(2) }), ctx('TRIAL'), at(20), 'GRACE', at(23)],
  ['…then UNAVAILABLE', facts({ isFirstStore: true, firstPublishedAt: at(2) }), ctx('TRIAL'), at(30), 'UNAVAILABLE', null],
  ['boundary: now = firstPublishedAt + trialDays → GRACE', facts({ isFirstStore: true, firstPublishedAt: at(2) }), ctx('TRIAL'), at(16), 'GRACE', at(23)],
  ['lapsed-paid first store, published after switch, no trialEndsAt → TRIAL until derived end', facts({ isFirstStore: true, firstPublishedAt: at(2), paidThrough: at(10) }), ctx('TRIAL'), at(12), 'TRIAL', at(16)],
  ['lapsed-paid first store after derived trial → GRACE from the later end', facts({ isFirstStore: true, firstPublishedAt: at(2), paidThrough: at(10) }), ctx('TRIAL'), at(20), 'GRACE', at(23)],
  ['lapsed-paid first store after grace → UNAVAILABLE', facts({ isFirstStore: true, firstPublishedAt: at(2), paidThrough: at(10) }), ctx('TRIAL'), at(23), 'UNAVAILABLE', null],
  ['lapsed-paid never-published first store → TRIAL with no end yet', facts({ isFirstStore: true, paidThrough: at(10) }), ctx('TRIAL'), at(40), 'TRIAL', null],
  ['first live before switch, stored trialEndsAt ≠ switch + trialDays → stored wins', facts({ isFirstStore: true, firstPublishedAt: at(-50), trialEndsAt: at(20) }), ctx('TRIAL'), at(17), 'TRIAL', at(20)],
  ['paid period ends during a stored trial, trial still running → TRIAL until trialEndsAt', facts({ isFirstStore: true, firstPublishedAt: at(2), trialEndsAt: at(16), paidThrough: at(10) }), ctx('TRIAL'), at(12), 'TRIAL', at(16)],
  ['stored trialEndsAt on a non-first store does not count', facts({ firstPublishedAt: at(2), trialEndsAt: at(16) }), ctx('TRIAL'), at(10), 'UNAVAILABLE', null],
  ['freeFirstStoreSince on a non-first store is not FREE', facts({ firstPublishedAt: at(2), freeFirstStoreSince: at(3) }), ctx('FREE'), at(10), 'UNAVAILABLE', null],
  // ACTIVE
  ['now < paidThrough → ACTIVE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), at(10), 'ACTIVE', at(40)],
  ['ACTIVE beats TRIAL', facts({ isFirstStore: true, firstPublishedAt: at(2), trialEndsAt: at(16), paidThrough: at(40) }), ctx('TRIAL'), at(10), 'ACTIVE', at(40)],
  ['ACTIVE beats FREE', facts({ isFirstStore: true, paidThrough: at(40) }), ctx('FREE'), at(10), 'ACTIVE', at(40)],
  ['paid period ended, within grace → GRACE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), at(43), 'GRACE', at(47)],
  ['paid period ended, after grace → UNAVAILABLE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), at(50), 'UNAVAILABLE', null],
  ['grace counts from the later of paid end and trial end', facts({ isFirstStore: true, trialEndsAt: at(16), paidThrough: at(10) }), ctx('TRIAL'), at(20), 'GRACE', at(23)],
  // Free start for other stores
  ['non-first live before switch → GRACE until switch + graceDays', facts({ firstPublishedAt: at(-50) }), ctx('FREE'), at(3), 'GRACE', at(7)],
  ['non-first live before switch, after grace → UNAVAILABLE', facts({ firstPublishedAt: at(-50) }), ctx('FREE'), at(8), 'UNAVAILABLE', null],
  ['non-first live before switch, old paid period → one grace from the switch', facts({ firstPublishedAt: at(-50), paidThrough: at(-20) }), ctx('FREE'), at(3), 'GRACE', at(7)],
  ['non-first live before switch, paid period ends after switch → grace from paid end', facts({ firstPublishedAt: at(-50), paidThrough: at(5) }), ctx('FREE'), at(8), 'GRACE', at(12)],
  ['…and UNAVAILABLE at paid end + graceDays', facts({ firstPublishedAt: at(-50), paidThrough: at(5) }), ctx('FREE'), at(12), 'UNAVAILABLE', null],
  ['non-first first published after switch, unpaid → UNAVAILABLE', facts({ firstPublishedAt: at(2) }), ctx('FREE'), at(3), 'UNAVAILABLE', null],
  ['non-first never published, unpaid → UNAVAILABLE', facts(), ctx('TRIAL'), at(3), 'UNAVAILABLE', null],
  // Boundaries: now equal to each end date
  ['boundary: now = paidThrough → GRACE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), at(40), 'GRACE', at(47)],
  ['boundary: 1 ms before paidThrough → ACTIVE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), new Date(at(40).getTime() - 1), 'ACTIVE', at(40)],
  ['boundary: now = paid grace end → UNAVAILABLE', facts({ firstPublishedAt: at(3), paidThrough: at(40) }), ctx('TRIAL'), at(47), 'UNAVAILABLE', null],
  ['boundary: now = trialEndsAt → GRACE', facts({ isFirstStore: true, trialEndsAt: at(16) }), ctx('TRIAL'), at(16), 'GRACE', at(23)],
  ['boundary: 1 ms before trialEndsAt → TRIAL', facts({ isFirstStore: true, trialEndsAt: at(16) }), ctx('TRIAL'), new Date(at(16).getTime() - 1), 'TRIAL', at(16)],
  ['boundary: now = trial grace end → UNAVAILABLE', facts({ isFirstStore: true, trialEndsAt: at(16) }), ctx('TRIAL'), at(23), 'UNAVAILABLE', null],
  ['boundary: now = switch + trialDays (computed trial) → GRACE', facts({ isFirstStore: true, firstPublishedAt: at(-50) }), ctx('TRIAL'), at(14), 'GRACE', at(21)],
  ['boundary: now = switch + graceDays (free start) → UNAVAILABLE', facts({ firstPublishedAt: at(-50) }), ctx('FREE'), at(7), 'UNAVAILABLE', null],
  ['boundary: published exactly at the switch is not live before it', facts({ firstPublishedAt: T0 }), ctx('FREE'), at(1), 'UNAVAILABLE', null],
];

describe('storeBillingStatus', () => {
  it.each(rows)('%s', (_name, f, c, now, status, until) => {
    expect(storeBillingStatus(f, c, now)).toEqual({ status, until });
  });
});

describe('canPublish', () => {
  it.each<[BillingStatus, boolean]>([
    ['NOT_REQUIRED', true], ['FREE', true], ['TRIAL', true], ['ACTIVE', true], ['GRACE', true], ['UNAVAILABLE', false],
  ])('%s → %s', (status, allowed) => expect(canPublish(status)).toBe(allowed));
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

describe('loadStoreBilling', () => {
  const db = jest.mocked(prisma, { shallow: false });
  const NOW = at(10);
  type Invoice = { priceCents: number; periodEnd: Date; voidedAt: Date | null; payments: Array<{ amountCents: number; reversedAt: Date | null }> };
  let invoices: Invoice[];
  type Policy = { id: string; mode: PlatformBillingMode; effectiveAt: Date; canceledAt: Date | null };
  let policies: Policy[];
  const policy = (id: string, mode: PlatformBillingMode, effectiveAt: Date, canceledAt: Date | null = null): Policy => ({ id, mode, effectiveAt, canceledAt });
  const liveBefore = { id: 's2', userId: 'u1', firstPublishedAt: at(-300), freeFirstStoreSince: null, trialEndsAt: null };

  beforeEach(() => {
    jest.resetAllMocks();
    invoices = [];
    db.store.findUniqueOrThrow.mockResolvedValue({
      id: 's2', userId: 'u1', firstPublishedAt: at(2), freeFirstStoreSince: null, trialEndsAt: null,
    } as never);
    db.store.findFirst.mockResolvedValue({ id: 's1' } as never);
    policies = [policy('p1', 'REQUIRED', T0)];
    // Applies the where filter and order the loader sends, like the database.
    db.platformBillingPolicy.findMany.mockImplementation(((args: { where: { canceledAt: null; effectiveAt: { lte: Date } } }) =>
      Promise.resolve(policies
        .filter((p) => p.canceledAt === null && p.effectiveAt <= args.where.effectiveAt.lte)
        .sort((a, b) => b.effectiveAt.getTime() - a.effectiveAt.getTime() || (a.id < b.id ? 1 : -1))
        .map(({ mode, effectiveAt }) => ({ mode, effectiveAt })))) as never);
    jest.mocked(readBillingSettings).mockResolvedValue(settings('FREE'));
    // Applies the where filter the loader sends (voided invoices and reversed payments excluded).
    db.merchantInvoice.findMany.mockImplementation(((args: { where: { voidedAt?: null } ; select: { payments: { where: { reversedAt: null } } } }) =>
      Promise.resolve(invoices
        .filter((i) => args.where.voidedAt !== null || i.voidedAt === null)
        .map((i) => ({ ...i, payments: i.payments.filter((p) => args.select.payments.where.reversedAt !== null || p.reversedAt === null) })))) as never);
  });

  const invoice = (periodEnd: Date, paid: number, extra: Partial<Invoice> = {}, reversedAt: Date | null = null): Invoice => ({
    priceCents: 1000, periodEnd, voidedAt: null, payments: paid ? [{ amountCents: paid, reversedAt }] : [], ...extra,
  });

  it('is ACTIVE through the latest paid invoice', async () => {
    invoices = [invoice(at(30), 1000), invoice(at(60), 600, {}, null)];
    invoices[1].payments.push({ amountCents: 400, reversedAt: null });
    const result = await loadStoreBilling('s2', NOW);
    expect(result).toEqual({
      status: 'ACTIVE', until: at(60),
      facts: { isFirstStore: false, firstPublishedAt: at(2), freeFirstStoreSince: null, trialEndsAt: null, paidThrough: at(60) },
    });
    expect(db.merchantInvoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ subscription: { storeId: 's2' }, voidedAt: null }),
    }));
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }));
    expect(db.platformBillingPolicy.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { canceledAt: null, effectiveAt: { lte: NOW } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
    }));
  });

  it('ignores a voided invoice', async () => {
    invoices = [invoice(at(60), 1000, { voidedAt: at(5) })];
    const result = await loadStoreBilling('s2', NOW);
    expect(result.facts.paidThrough).toBeNull();
    expect(result.status).toBe('UNAVAILABLE');
  });

  it('treats an invoice whose payment was reversed as unpaid', async () => {
    invoices = [invoice(at(60), 1000, {}, at(5))];
    const result = await loadStoreBilling('s2', NOW);
    expect(result.facts.paidThrough).toBeNull();
    expect(result.status).toBe('UNAVAILABLE');
  });

  it('treats a part-paid invoice as unpaid', async () => {
    invoices = [invoice(at(30), 1000), invoice(at(60), 999)];
    const result = await loadStoreBilling('s2', NOW);
    expect(result.facts.paidThrough).toEqual(at(30));
    expect(result.status).toBe('ACTIVE');
  });

  it('marks the owner first store and gives it FREE', async () => {
    db.store.findFirst.mockResolvedValue({ id: 's2' } as never);
    const result = await loadStoreBilling('s2', NOW);
    expect(result.facts.isFirstStore).toBe(true);
    expect(result.status).toBe('FREE');
  });

  it('uses requiredSince from the REQUIRED policy for the free start', async () => {
    db.store.findUniqueOrThrow.mockResolvedValue({
      id: 's2', userId: 'u1', firstPublishedAt: at(-30), freeFirstStoreSince: null, trialEndsAt: null,
    } as never);
    expect(await loadStoreBilling('s2', at(3))).toMatchObject({ status: 'GRACE', until: at(7) });
  });

  it('is NOT_REQUIRED under another policy or none', async () => {
    policies = [policy('p1', 'REQUIRED', at(-100)), policy('p2', 'SUBSCRIPTIONS', T0)];
    expect((await loadStoreBilling('s2', NOW)).status).toBe('NOT_REQUIRED');
    policies = [];
    expect((await loadStoreBilling('s2', NOW)).status).toBe('NOT_REQUIRED');
  });

  it('ignores a REQUIRED policy not yet in effect', async () => {
    policies = [policy('p1', 'OFF', at(-100)), policy('p2', 'REQUIRED', at(20))];
    expect((await loadStoreBilling('s2', NOW)).status).toBe('NOT_REQUIRED');
  });

  it('keeps requiredSince at the earliest of consecutive REQUIRED policies', async () => {
    db.store.findUniqueOrThrow.mockResolvedValue(liveBefore as never);
    policies = [policy('p1', 'OFF', at(-200)), policy('p2', 'REQUIRED', T0), policy('p3', 'REQUIRED', at(5))];
    // Grace from T0 (until T0+7), not from the later REQUIRED row (which would run until T0+12).
    expect(await loadStoreBilling('s2', at(6))).toMatchObject({ status: 'GRACE', until: at(7) });
    expect((await loadStoreBilling('s2', at(8))).status).toBe('UNAVAILABLE');
  });

  it('starts a new run after REQUIRED → OFF → REQUIRED', async () => {
    db.store.findUniqueOrThrow.mockResolvedValue(liveBefore as never);
    policies = [policy('p1', 'REQUIRED', at(-100)), policy('p2', 'OFF', at(-50)), policy('p3', 'REQUIRED', T0)];
    expect(await loadStoreBilling('s2', at(3))).toMatchObject({ status: 'GRACE', until: at(7) });
  });

  it('ignores canceled policies when finding the run', async () => {
    db.store.findUniqueOrThrow.mockResolvedValue(liveBefore as never);
    // The run starts at T0-10: the canceled REQUIRED row at T0-40 does not extend it back, and the canceled OFF
    // row at T0-5 does not replace it as the current policy.
    policies = [
      policy('pa', 'OFF', at(-60)), policy('pb', 'REQUIRED', at(-40), at(-41)), policy('pc', 'REQUIRED', at(-10)),
      policy('pd', 'OFF', at(-5), at(-6)),
    ];
    expect(await loadStoreBilling('s2', at(-4))).toMatchObject({ status: 'GRACE', until: at(-3) });
    expect((await loadStoreBilling('s2', at(-3))).status).toBe('UNAVAILABLE');
  });

  it('treats an invoice as unpaid when a reversal drops the payments below the price', async () => {
    invoices = [{ priceCents: 1000, periodEnd: at(60), voidedAt: null, payments: [
      { amountCents: 600, reversedAt: null }, { amountCents: 400, reversedAt: at(5) },
    ] }];
    const result = await loadStoreBilling('s2', NOW);
    expect(result.facts.paidThrough).toBeNull();
    expect(result.status).toBe('UNAVAILABLE');
  });

  it('reads through a transaction client when one is passed', async () => {
    const tx = {
      store: { findUniqueOrThrow: jest.fn().mockResolvedValue(liveBefore), findFirst: jest.fn().mockResolvedValue({ id: 's2' }) },
      merchantInvoice: { findMany: jest.fn().mockResolvedValue([]) },
      platformBillingPolicy: { findMany: jest.fn().mockResolvedValue([{ mode: 'REQUIRED', effectiveAt: T0 }]) },
    };
    const result = await loadStoreBilling('s2', NOW, tx as unknown as Prisma.TransactionClient);
    expect(result).toMatchObject({ status: 'FREE', facts: { isFirstStore: true } });
    expect(tx.store.findUniqueOrThrow).toHaveBeenCalled();
    expect(tx.merchantInvoice.findMany).toHaveBeenCalled();
    expect(tx.platformBillingPolicy.findMany).toHaveBeenCalled();
    expect(readBillingSettings).toHaveBeenCalledWith(tx);
    expect(db.store.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(db.store.findFirst).not.toHaveBeenCalled();
    expect(db.merchantInvoice.findMany).not.toHaveBeenCalled();
    expect(db.platformBillingPolicy.findMany).not.toHaveBeenCalled();
  });
});
