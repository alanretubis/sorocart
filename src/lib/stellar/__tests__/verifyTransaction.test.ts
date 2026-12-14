/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchTransactionPayments } from '@/lib/stellar/horizon';
import { MAX_EXTRA_PAYMENTS, settleOrderWithTransaction } from '@/lib/stellar/verifyTransaction';
import type { HorizonPayment } from '@/lib/stellar/payment';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), orderRefund: { findUnique: jest.fn() },
  store: { findUnique: jest.fn() },
  order: { findFirst: jest.fn(), updateMany: jest.fn() },
  platformBillingPolicy: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchTransactionPayments: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();
const HASH = 'cd'.repeat(32);
const MEMO = 'SC-ABC234DEFG';

const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1', storeId: 'st', paymentStatus: 'UNPAID', paymentMemo: MEMO, total: new Prisma.Decimal('12.5'), assetCode: 'XLM', ...over,
});
const pay = (over: Partial<HorizonPayment> = {}): HorizonPayment => ({
  transactionHash: HASH, transactionSuccessful: true, createdAt: '2026-11-18T01:00:00Z', type: 'payment', to: OWNER,
  asset: { native: true }, amount: '12.5000000', memoType: 'text', memo: MEMO, ...over,
});
const findFirst = prisma.order.findFirst as jest.Mock;

// The per-order throttle remembers when each order was last checked; move the clock well past it per test.
let clock = Date.parse('2026-11-18T00:00:00Z');
beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  clock += 60_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  // First lookup: the order by id. Second: any order already holding this hash (paid or extra).
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order()));
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: OWNER } });
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (prisma.platformBillingPolicy.findFirst as jest.Mock).mockResolvedValue(null);
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay()]);
});

test('a matching XLM payment marks the order paid with a conditional update', async () => {
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('settled');
  expect(fetchTransactionPayments).toHaveBeenCalledWith(HASH);
  expect(prisma.order.updateMany).toHaveBeenCalledWith({
    where: { id: 'o1', storeId: 'st', paymentStatus: 'UNPAID' },
    data: { paymentStatus: 'PAID', paidAt: new Date('2026-11-18T01:00:00Z'), paidTxHash: HASH, paidAmount: new Prisma.Decimal('12.5') },
  });
});

test('a matching USDC payment with the configured issuer settles', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order({ assetCode: 'USDC' })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay({ asset: { native: false, code: 'USDC', issuer: ISSUER } })]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('settled');
});

test('a cancelled order that the transaction pays still settles (the money arrived)', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order({ status: 'CANCELLED' })));
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('settled');
});

test.each([
  ['a wrong memo', { memo: 'SC-ZZZZZZZZZZ' }],
  ['another destination', { to: Keypair.random().publicKey() }],
  ['underpayment', { amount: '12.4999999' }],
  ['a credit asset instead of XLM', { asset: { native: false as const, code: 'XLM', issuer: ISSUER } }],
  ['a failed transaction', { transactionSuccessful: false }],
])('%s does not settle', async (_n, over) => {
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay(over)]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('a USDC payment from the wrong issuer does not settle', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order({ assetCode: 'USDC' })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay({ asset: { native: false, code: 'USDC', issuer: Keypair.random().publicKey() } })]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
});

test('Horizon not knowing the transaction yet (or failing) changes nothing', async () => {
  (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('a hash already recorded on another order is refused before asking Horizon', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? { id: 'o2' } : order()));
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(fetchTransactionPayments).not.toHaveBeenCalled();
});

test('a unique-index race on the hash is caught and reported as not settled', async () => {
  (prisma.order.updateMany as jest.Mock).mockRejectedValue(new Error('Unique constraint failed on paidTxHash'));
  await expect(settleOrderWithTransaction('o1', 'st', HASH)).resolves.toBe(false);
});

test('losing the race to another check (count 0) is not settled by this call', async () => {
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
});

test.each([
  ['already paid by this very transaction', { paymentStatus: 'PAID', paidTxHash: HASH }],
  ['without a memo', { paymentMemo: null }],
  ['in a non-payable asset', { assetCode: 'EURC' }],
])('an order %s is left alone without asking Horizon', async (_n, over) => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order(over)));
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(fetchTransactionPayments).not.toHaveBeenCalled();
});

test('an unknown order or one in another store is left alone', async () => {
  findFirst.mockResolvedValue(null);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(fetchTransactionPayments).not.toHaveBeenCalled();
});

test('payments disabled settles nothing', async () => {
  process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'public';
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(fetchTransactionPayments).not.toHaveBeenCalled();
});

test('a database failure is reported as not settled, never thrown', async () => {
  findFirst.mockRejectedValue(new Error('db down'));
  await expect(settleOrderWithTransaction('o1', 'st', HASH)).resolves.toBe(false);
});

test('at most one Horizon check per order every 5 seconds; a throttled call changes nothing', async () => {
  (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(await settleOrderWithTransaction('o1', 'st', 'ee'.repeat(32))).toBe(false);
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(1);
  clock += 4_999;
  await settleOrderWithTransaction('o1', 'st', HASH);
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(1);
  clock += 1;
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay()]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('settled');
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(2);
});

test('the throttle is per order: another order is checked at once', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : order({ id: args.where.id })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
  await settleOrderWithTransaction('o1', 'st', HASH);
  await settleOrderWithTransaction('o2', 'st', HASH);
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(2);
});

describe('a second payment of an order already paid', () => {
  const FIRST = 'ab'.repeat(32);
  const paid = (over: Record<string, unknown> = {}) => order({ paymentStatus: 'PAID', paidTxHash: FIRST, extraTxHashes: [], ...over });
  beforeEach(() => {
    findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : paid()));
  });

  test('a matching payment is recorded as an extra, never touching the original payment', async () => {
    expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('extra');
    expect(fetchTransactionPayments).toHaveBeenCalledWith(HASH);
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', storeId: 'st', paymentStatus: 'PAID', NOT: { extraTxHashes: { has: HASH } } },
      data: { extraTxHashes: { push: HASH } },
    });
  });

  test('the hash lookup covers paid and extra hashes on every order', async () => {
    await settleOrderWithTransaction('o1', 'st', HASH);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ paidTxHash: HASH }, { extraTxHashes: { has: HASH } }] } }));
  });

  test('re-sending the order\'s own payment is not an extra, and Horizon is not asked', async () => {
    expect(await settleOrderWithTransaction('o1', 'st', FIRST)).toBe(false);
    expect(fetchTransactionPayments).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  test('a hash another order (or this one) already holds is refused before asking Horizon', async () => {
    findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? { id: 'o2' } : paid()));
    expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
    expect(fetchTransactionPayments).not.toHaveBeenCalled();
  });

  test('an order already holding 10 extras records no more', async () => {
    findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('OR' in args.where ? null : paid({ extraTxHashes: Array.from({ length: 10 }, (_, i) => String(i).repeat(64)) })));
    expect(MAX_EXTRA_PAYMENTS).toBe(10);
    expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
    expect(fetchTransactionPayments).not.toHaveBeenCalled();
  });

  test.each([['a short amount', { amount: '12.4' }], ['a wrong memo', { memo: 'SC-ZZZZZZZZZZ' }], ['a failed transaction', { transactionSuccessful: false }]])(
    '%s is not recorded', async (_n, over) => {
      (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay(over)]);
      expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });

  test('losing a race (count 0) is not recorded by this call', async () => {
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  });

  test('the per-order throttle applies here too', async () => {
    (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
    await settleOrderWithTransaction('o1', 'st', HASH);
    await settleOrderWithTransaction('o1', 'st', HASH);
    expect(fetchTransactionPayments).toHaveBeenCalledTimes(1);
  });
});

test('a report that loses the race to another check (now paid by another transaction) is recorded as an extra', async () => {
  const FIRST = 'ab'.repeat(32);
  let reads = 0;
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => {
    if ('OR' in args.where) return null;
    reads++;
    // Read as unpaid first; by the time the write runs, polling has settled it with the QR payment.
    return reads === 1 ? order() : order({ paymentStatus: 'PAID', paidTxHash: FIRST, extraTxHashes: [] });
  });
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe('extra');
  expect(prisma.order.updateMany).toHaveBeenLastCalledWith({
    where: { id: 'o1', storeId: 'st', paymentStatus: 'PAID', NOT: { extraTxHashes: { has: HASH } } },
    data: { extraTxHashes: { push: HASH } },
  });
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(1);
});

test('losing the race to this same transaction (another check settled it with it) records nothing extra', async () => {
  let reads = 0;
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => {
    if ('OR' in args.where) return null;
    reads++;
    return reads === 1 ? order() : order({ paymentStatus: 'PAID', paidTxHash: HASH, extraTxHashes: [] });
  });
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('a store with no saved address whose account has no wallet settles nothing and asks Horizon nothing', async () => {
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: null } });
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(fetchTransactionPayments).not.toHaveBeenCalled();
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});
