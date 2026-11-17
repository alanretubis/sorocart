/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchTransactionPayments } from '@/lib/stellar/horizon';
import { settleOrderWithTransaction } from '@/lib/stellar/verifyTransaction';
import type { HorizonPayment } from '@/lib/stellar/payment';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  store: { findUnique: jest.fn() },
  order: { findFirst: jest.fn(), updateMany: jest.fn() },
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
  clock += 60_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  // First lookup: the order by id. Second: another order already holding this hash.
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order()));
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: OWNER } });
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay()]);
});

test('a matching XLM payment marks the order paid with a conditional update', async () => {
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(true);
  expect(fetchTransactionPayments).toHaveBeenCalledWith(HASH);
  expect(prisma.order.updateMany).toHaveBeenCalledWith({
    where: { id: 'o1', storeId: 'st', paymentStatus: 'UNPAID' },
    data: { paymentStatus: 'PAID', paidAt: new Date('2026-11-18T01:00:00Z'), paidTxHash: HASH, paidAmount: new Prisma.Decimal('12.5') },
  });
});

test('a matching USDC payment with the configured issuer settles', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order({ assetCode: 'USDC' })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay({ asset: { native: false, code: 'USDC', issuer: ISSUER } })]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(true);
});

test('a cancelled order that the transaction pays still settles (the money arrived)', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order({ status: 'CANCELLED' })));
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(true);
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
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order({ assetCode: 'USDC' })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue([pay({ asset: { native: false, code: 'USDC', issuer: Keypair.random().publicKey() } })]);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
});

test('Horizon not knowing the transaction yet (or failing) changes nothing', async () => {
  (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('a hash already recorded on another order is refused before asking Horizon', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? { id: 'o2' } : order()));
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
  ['already paid', { paymentStatus: 'PAID' }],
  ['without a memo', { paymentMemo: null }],
  ['in a non-payable asset', { assetCode: 'EURC' }],
])('an order %s is left alone without asking Horizon', async (_n, over) => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order(over)));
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
  expect(await settleOrderWithTransaction('o1', 'st', HASH)).toBe(true);
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(2);
});

test('the throttle is per order: another order is checked at once', async () => {
  findFirst.mockImplementation(async (args: { where: Record<string, unknown> }) => ('paidTxHash' in args.where ? null : order({ id: args.where.id })));
  (fetchTransactionPayments as jest.Mock).mockResolvedValue(null);
  await settleOrderWithTransaction('o1', 'st', HASH);
  await settleOrderWithTransaction('o2', 'st', HASH);
  expect(fetchTransactionPayments).toHaveBeenCalledTimes(2);
});
