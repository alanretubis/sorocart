/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchRecentPayments } from '@/lib/stellar/horizon';
import { settleStoreOrders } from '@/lib/stellar/settle';
import type { HorizonPayment } from '@/lib/stellar/payment';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), orderRefund: { findUnique: jest.fn() },
  store: { updateMany: jest.fn(), findUnique: jest.fn() },
  order: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
} }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchRecentPayments: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const CUSTOM = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();

const order = (id: string, memo: string, over: Record<string, unknown> = {}) => ({
  id, paymentMemo: memo, total: new Prisma.Decimal('10'), assetCode: 'XLM', createdAt: new Date('2026-11-17T01:00:00Z'), ...over,
});
const pay = (memo: string, over: Partial<HorizonPayment> = {}): HorizonPayment => ({
  transactionHash: `h-${memo}`, transactionSuccessful: true, createdAt: '2026-11-17T01:05:00Z', type: 'payment', to: OWNER,
  asset: { native: true }, amount: '10.0000000', memoType: 'text', memo, ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (prisma.order.findFirst as jest.Mock).mockImplementation((args) => args.where.OR ? null : { paymentStatus: 'UNPAID', extraTxHashes: [] });
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  (prisma.store.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: OWNER } });
  (prisma.order.findMany as jest.Mock).mockResolvedValue([order('o1', 'SC-AAAAAAAAAA')]);
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA')]);
});
const settled = () => (prisma.order.updateMany as jest.Mock).mock.calls.map((c) => c[0]);

test('does nothing at all when payments are disabled', async () => {
  process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'mainnet';
  await settleStoreOrders('st');
  expect(prisma.store.updateMany).not.toHaveBeenCalled();
  expect(fetchRecentPayments).not.toHaveBeenCalled();
});

test('does nothing when another check holds the throttle', async () => {
  (prisma.store.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  await settleStoreOrders('st');
  expect(fetchRecentPayments).not.toHaveBeenCalled();
  const claim = (prisma.store.updateMany as jest.Mock).mock.calls[0][0];
  expect(claim.where.OR).toEqual([{ lastPaymentCheckAt: null }, { lastPaymentCheckAt: { lt: expect.any(Date) } }]);
});

test('settles a matching order, recording hash, time and amount, with a conditional update', async () => {
  await settleStoreOrders('st');
  expect(settled()).toEqual([{
    where: { id: 'o1', storeId: 'st', paymentStatus: 'UNPAID' },
    data: { paymentStatus: 'PAID', paidAt: new Date('2026-11-17T01:05:00Z'), paidTxHash: 'h-SC-AAAAAAAAAA', paidAmount: new Prisma.Decimal('10') },
  }]);
  expect(fetchRecentPayments).toHaveBeenCalledWith(OWNER, { sinceMs: new Date('2026-11-17T01:00:00Z').getTime() - 5 * 60 * 1000 });
});

test('settles several orders from one Horizon request', async () => {
  (prisma.order.findMany as jest.Mock).mockResolvedValue([order('o2', 'SC-BBBBBBBBBB'), order('o1', 'SC-AAAAAAAAAA')]);
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA'), pay('SC-BBBBBBBBBB')]);
  await settleStoreOrders('st');
  expect(fetchRecentPayments).toHaveBeenCalledTimes(1);
  expect(settled().map((c) => c.where.id).sort()).toEqual(['o1', 'o2']);
});

test.each([
  ['an underpayment', { amount: '9.9999999' }],
  ['a wrong memo', { memo: 'SC-ZZZZZZZZZZ' }],
  ['a failed transaction', { transactionSuccessful: false }],
  ['another address', { to: Keypair.random().publicKey() }],
  ['a credit asset coded XLM', { asset: { native: false, code: 'XLM', issuer: ISSUER } as HorizonPayment['asset'] }],
])('leaves the order unpaid for %s', async (_n, over) => {
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA', over)]);
  await settleStoreOrders('st');
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('a USDC order settles only with the configured issuer', async () => {
  (prisma.order.findMany as jest.Mock).mockResolvedValue([order('o1', 'SC-AAAAAAAAAA', { assetCode: 'usdc' })]);
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA', { asset: { native: false, code: 'USDC', issuer: Keypair.random().publicKey() } })]);
  await settleStoreOrders('st');
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA', { asset: { native: false, code: 'USDC', issuer: ISSUER } })]);
  await settleStoreOrders('st');
  expect(settled()).toHaveLength(1);
});

test('one payment never settles two orders', async () => {
  (prisma.order.findMany as jest.Mock).mockResolvedValue([order('o1', 'SC-AAAAAAAAAA'), order('o2', 'SC-AAAAAAAAAA')]);
  await settleStoreOrders('st');
  expect(settled()).toHaveLength(1);
});

test('only unpaid orders with a memo are asked for, newest first, at most 20', async () => {
  await settleStoreOrders('st');
  expect((prisma.order.findMany as jest.Mock).mock.calls[0][0]).toMatchObject({
    where: { storeId: 'st', paymentStatus: 'UNPAID', paymentMemo: { not: null } }, orderBy: { createdAt: 'desc' }, take: 20,
  });
});

test('does not call Horizon when there is nothing unpaid', async () => {
  (prisma.order.findMany as jest.Mock).mockResolvedValue([]);
  await settleStoreOrders('st');
  expect(fetchRecentPayments).not.toHaveBeenCalled();
});

test("uses the store's payment address when set, else the owner's wallet", async () => {
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM, user: { publicKey: OWNER } });
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA', { to: CUSTOM })]);
  await settleStoreOrders('st');
  expect((fetchRecentPayments as jest.Mock).mock.calls[0][0]).toBe(CUSTOM);
  expect(settled()).toHaveLength(1);
});

test('an order priced in another asset is skipped', async () => {
  (prisma.order.findMany as jest.Mock).mockResolvedValue([order('o1', 'SC-AAAAAAAAAA', { assetCode: 'EURC' })]);
  await settleStoreOrders('st');
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});

test('errors are swallowed: a Horizon failure, a database error and a unique violation on the hash', async () => {
  (fetchRecentPayments as jest.Mock).mockRejectedValue(new Error('horizon down'));
  await expect(settleStoreOrders('st')).resolves.toBeUndefined();
  (prisma.store.updateMany as jest.Mock).mockRejectedValue(new Error('db down'));
  await expect(settleStoreOrders('st')).resolves.toBeUndefined();
  (prisma.store.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (fetchRecentPayments as jest.Mock).mockResolvedValue([pay('SC-AAAAAAAAAA')]);
  (prisma.order.updateMany as jest.Mock).mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
  await expect(settleStoreOrders('st')).resolves.toBeUndefined();
});

test('a store with no saved address whose account has no wallet is never checked against a null destination', async () => {
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: null } });
  await settleStoreOrders('st');
  expect(fetchRecentPayments).not.toHaveBeenCalled();
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});
