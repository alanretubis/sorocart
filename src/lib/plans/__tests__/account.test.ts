/** @jest-environment node */
import { readBillingSettings } from '@/lib/billing/settings';
import { confirmPayment, keepPlan, moveDown, preparePayment, startTrial } from '@/lib/plans/account';
import { PLAN_SEED } from '@/lib/plans/catalog';
import { fetchRecentPayments, fetchTransactionPayments } from '@/lib/stellar/horizon';
import type { HorizonPayment } from '@/lib/stellar/payment';

// One account's rows in memory, so a payment's effect on the plan is checked through the same code that reads it.
type Sub = { userId: string; trialEndsAt: Date | null; paidPlan: string | null; paidThrough: Date | null; nextPlan: string | null; suspendedAt: Date | null };
type Invoice = { id: string; userId: string; planKey: string; planName: string; priceCents: number; memo: string; issuedAt: Date; paidAt: Date | null; txHash: string | null; periodStart?: Date; periodEnd?: Date };
let mockSub: Sub | null;
let mockInvoices: Invoice[];
let mockMode: string;
let mockUsage: { stores: number; products: number };
let mockOrderUsesHash: boolean;

jest.mock('@/lib/db/prisma', () => {
  const upsert = async ({ update, create }: { update: Partial<Sub>; create: Partial<Sub> }) => {
    mockSub = mockSub ? { ...mockSub, ...update } : { userId: 'u1', trialEndsAt: null, paidPlan: null, paidThrough: null, nextPlan: null, suspendedAt: null, ...create };
  };
  const db = {
    $transaction: (fn: (tx: unknown) => unknown) => fn(db), $executeRaw: async () => 1, $queryRaw: async () => [],
    platformBillingPolicy: { findFirst: async () => ({ mode: mockMode }) },
    accountSubscription: { findUnique: async () => mockSub, upsert, update: async ({ data }: { data: Partial<Sub> }) => { mockSub = { ...mockSub!, ...data }; } },
    accountPlan: { findMany: async () => PLAN_SEED.map((p) => ({ key: p.key, name: p.name, priceCents: p.priceCents, storeLimit: p.limits.stores, productLimit: p.limits.products, orderLimit: p.limits.ordersPerMonth, storageMb: p.limits.storageMb })) },
    store: { count: async () => mockUsage.stores }, product: { count: async () => mockUsage.products }, storeUpload: { aggregate: async () => ({ _sum: { size: null } }) },
    order: { count: async () => 0, findFirst: async () => (mockOrderUsesHash ? { id: 'o1' } : null) },
    accountInvoice: {
      findMany: async () => mockInvoices.filter((i) => !i.paidAt),
      findFirst: async ({ where }: { where: { id?: string; userId: string; planKey?: string } }) =>
        mockInvoices.find((i) => i.userId === where.userId && (where.id ? i.id === where.id : i.planKey === where.planKey && !i.paidAt)) ?? null,
      findUnique: async ({ where }: { where: { id?: string; txHash?: string } }) => mockInvoices.find((i) => (where.id ? i.id === where.id : i.txHash === where.txHash)) ?? null,
      create: async ({ data }: { data: Omit<Invoice, 'id' | 'paidAt' | 'txHash'> }) => {
        const row = { paidAt: null, txHash: null, ...data, id: `i${mockInvoices.length + 1}` };
        mockInvoices.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string }; data: Partial<Invoice> }) => {
        const row = mockInvoices.find((i) => i.id === where.id && !i.paidAt);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
    },
  };
  return { prisma: db };
});
jest.mock('@/lib/billing/settings', () => ({ readBillingSettings: jest.fn() }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchRecentPayments: jest.fn(), fetchTransactionPayments: jest.fn() }));
jest.mock('@/lib/stellar/paymentConfig', () => ({ ...jest.requireActual('@/lib/stellar/paymentConfig'), paymentsEnabled: () => true, usdcIssuer: () => 'GISSUER', horizonBaseUrl: () => 'http://horizon' }));

const NOW = new Date('2030-01-10T00:00:00.000Z');
const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const HASH = 'a'.repeat(64);
const sub = (over: Partial<Sub>): Sub => ({ userId: 'u1', trialEndsAt: null, paidPlan: null, paidThrough: null, nextPlan: null, suspendedAt: null, ...over });
const payment = (over: Partial<HorizonPayment> = {}): HorizonPayment => ({
  transactionHash: HASH, transactionSuccessful: true, createdAt: NOW.toISOString(), type: 'payment', to: 'GBILLING',
  asset: { native: false, code: 'USDC', issuer: 'GISSUER' }, amount: '9.0000000', memoType: 'text', memo: mockInvoices[0]?.memo ?? null, ...over,
});
async function prepared(plan = 'STANDARD') {
  const result = await preparePayment('u1', plan, NOW);
  if (result.paid) throw new Error('already paid');
  return result.payment;
}

beforeEach(() => {
  mockSub = null; mockInvoices = []; mockMode = 'REQUIRED'; mockUsage = { stores: 1, products: 5 }; mockOrderUsesHash = false;
  jest.mocked(readBillingSettings).mockResolvedValue({ storeLimit: 1, trialDays: 14, graceDays: 7, billingAddress: 'GBILLING' });
  jest.mocked(fetchRecentPayments).mockResolvedValue([]);
  jest.mocked(fetchTransactionPayments).mockReset();
});

test('a verified payment moves the account to the plan for one month', async () => {
  const invoice = await prepared();
  expect(invoice).toMatchObject({ amount: '9.00', destination: 'GBILLING', usdcIssuer: 'GISSUER', memo: expect.stringMatching(/^SCB-[2-9A-HJ-NP-Z]{10}$/) });
  jest.mocked(fetchTransactionPayments).mockResolvedValue([payment()]);
  await expect(confirmPayment('u1', invoice.invoiceId, HASH, NOW)).resolves.toBe('paid');
  expect(mockSub).toMatchObject({ paidPlan: 'STANDARD', paidThrough: at('2030-02-10'), nextPlan: null });
  // Reporting it again changes nothing.
  await expect(confirmPayment('u1', invoice.invoiceId, HASH, at('2030-01-12'))).resolves.toBe('paid');
  expect(mockSub?.paidThrough).toEqual(at('2030-02-10'));
});

test.each<[string, Partial<HorizonPayment>]>([
  ['a short amount', { amount: '8.9999999' }], ['another destination', { to: 'GOTHER' }], ['XLM', { asset: { native: true } }],
  ['another issuer', { asset: { native: false, code: 'USDC', issuer: 'GFAKE' } }], ['another memo', { memo: 'SCB-2222222222' }],
  ['a failed transaction', { transactionSuccessful: false }],
])('%s does not pay the invoice', async (_name, over) => {
  const invoice = await prepared();
  jest.mocked(fetchTransactionPayments).mockResolvedValue([payment(over)]);
  await expect(confirmPayment('u1', invoice.invoiceId, HASH, NOW)).rejects.toMatchObject({ status: 409 });
  expect(mockSub).toBeNull();
});

test('a transaction the network does not know yet is pending; one that paid an order is refused', async () => {
  const invoice = await prepared();
  jest.mocked(fetchTransactionPayments).mockResolvedValue(null);
  await expect(confirmPayment('u1', invoice.invoiceId, HASH, NOW)).resolves.toBe('pending');
  mockOrderUsesHash = true;
  jest.mocked(fetchTransactionPayments).mockResolvedValue([payment()]);
  await expect(confirmPayment('u1', invoice.invoiceId, HASH, NOW)).rejects.toMatchObject({ message: 'This payment was already used.' });
  expect(mockSub).toBeNull();
});

test("another account cannot confirm this account's invoice", async () => {
  const invoice = await prepared();
  await expect(confirmPayment('u2', invoice.invoiceId, HASH, NOW)).rejects.toMatchObject({ status: 404 });
});

test('a payment whose confirmation was lost is found, not asked for again', async () => {
  await prepared();
  jest.mocked(fetchRecentPayments).mockResolvedValue([payment()]);
  await expect(preparePayment('u1', 'STANDARD', NOW)).resolves.toEqual({ paid: true });
  expect(mockSub?.paidPlan).toBe('STANDARD');
});

test('preparing twice reuses the unpaid invoice', async () => {
  expect((await prepared()).memo).toBe((await prepared()).memo);
  expect(mockInvoices).toHaveLength(1);
});

test('an active plan renews only near its end, and a lower plan is not bought', async () => {
  mockSub = sub({ paidPlan: 'PREMIUM', paidThrough: at('2030-02-05') });
  await expect(preparePayment('u1', 'PREMIUM', NOW)).rejects.toMatchObject({ message: 'You can renew in the last 7 days of your paid period.' });
  await expect(preparePayment('u1', 'STANDARD', NOW)).rejects.toMatchObject({ status: 409 });
  mockSub = sub({ paidPlan: 'PREMIUM', paidThrough: at('2030-01-15') });
  await expect(preparePayment('u1', 'PREMIUM', NOW)).resolves.toMatchObject({ paid: false });
});

test('a trial starts once', async () => {
  await startTrial('u1', NOW);
  expect(mockSub?.trialEndsAt).toEqual(at('2030-01-24'));
  await expect(startTrial('u1', at('2030-03-01'))).rejects.toMatchObject({ status: 409 });
});

test('a downgrade needs the account to fit, waits for the period to end, and can be undone', async () => {
  mockSub = sub({ paidPlan: 'STANDARD', paidThrough: at('2030-02-05') });
  mockUsage = { stores: 2, products: 50 };
  await expect(moveDown('u1', 'FREE', NOW)).rejects.toMatchObject({ message: 'Your account has more stores and products than Free includes. Remove some, then try again.' });
  mockUsage = { stores: 1, products: 10 };
  await moveDown('u1', 'FREE', NOW);
  expect(mockSub).toMatchObject({ paidPlan: 'STANDARD', nextPlan: 'FREE' });
  await keepPlan('u1', NOW);
  expect(mockSub?.nextPlan).toBeNull();
  await expect(moveDown('u1', 'PREMIUM', NOW)).rejects.toMatchObject({ status: 409 });
});

test('nothing changes outside the required mode or while suspended', async () => {
  mockMode = 'OFF';
  await expect(startTrial('u1', NOW)).rejects.toMatchObject({ status: 409 });
  mockMode = 'REQUIRED';
  mockSub = sub({ suspendedAt: NOW });
  await expect(startTrial('u1', NOW)).rejects.toMatchObject({ status: 403 });
  await expect(preparePayment('u1', 'STANDARD', NOW)).rejects.toMatchObject({ status: 403 });
});
