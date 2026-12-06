/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { originalRefundTransfer, verifyRefundTransfer } from '@/lib/stellar/refundEvidence';
import { prepareOwnerRefund, readOwnerRefunds, recordOwnerRefund } from '../store';
jest.mock('@/lib/db/prisma', () => ({ prisma: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), store: { updateMany: jest.fn() },
  order: { findFirst: jest.fn() }, orderRefund: { findUnique: jest.fn(), create: jest.fn() },
  merchantCommission: { findUnique: jest.fn() },
} }));
jest.mock('@/lib/stellar/refundEvidence', () => ({ originalRefundTransfer: jest.fn(), verifyRefundTransfer: jest.fn() }));
const ORIGINAL = 'ab'.repeat(32); const HASH = 'cd'.repeat(32);
const key = { publicKey: 'owner', number: 1 };
const input = { originalPaymentTxHash: ORIGINAL, amount: '5', txHash: HASH };
const original = { hash: ORIGINAL, operationId: '1001', ledger: 1, from: 'buyer', to: 'merchant', assetCode: 'XLM', assetIssuer: null, amount: new Prisma.Decimal(20), memo: 'SC-MEMO', at: new Date('2026-11-23') };
const refund = { ...original, hash: HASH, operationId: '2001', ledger: 2, from: 'merchant', to: 'buyer', amount: new Prisma.Decimal(5) };
const row = (over: Record<string, unknown> = {}) => ({ id: 'o', storeId: 's', number: 1, paymentStatus: 'PAID', paymentMemo: original.memo, paidTxHash: ORIGINAL, paidAmount: new Prisma.Decimal(20), total: new Prisma.Decimal(20), extraTxHashes: [], refunds: [], ...over });
const saved = (amount = '5') => ({ id: 'r', orderId: 'o', originalPaymentTxHash: ORIGINAL, originalPaymentOperationId: '1001', originalAmount: new Prisma.Decimal(20), refundTxHash: HASH, refundOperationId: '2001', amount: new Prisma.Decimal(amount), refundedAt: new Date('2026-11-23'), assetCode: 'XLM' });
beforeEach(() => {
  jest.resetAllMocks(); process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : row());
  (prisma.store.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (originalRefundTransfer as jest.Mock).mockResolvedValue(original);
  (verifyRefundTransfer as jest.Mock).mockResolvedValue(refund);
  (prisma.orderRefund.create as jest.Mock).mockResolvedValue(saved());
});
test('reading stored refunds never queries Horizon', async () => {
  expect((await readOwnerRefunds(key)).records).toEqual([]);
  expect(originalRefundTransfer).not.toHaveBeenCalled();
});
test('authorization precedes ledger access', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(recordOwnerRefund(key, input)).rejects.toMatchObject({ status: 404 });
  expect(originalRefundTransfer).not.toHaveBeenCalled();
  expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { number: 1, store: { user: { publicKey: 'owner' } } } }));
});
test('prepare derives the reverse addresses and remaining amount from evidence', async () => {
  expect(await prepareOwnerRefund(key, ORIGINAL)).toMatchObject({ fromAddress: 'merchant', toAddress: 'buyer', remaining: '20.00', memo: original.memo });
});
test('stores evidence immutably and does not update the order, issue, stock or discount', async () => {
  const result = await recordOwnerRefund(key, input);
  expect(result.created).toBe(true);
  expect(result.refunds.payments[0]).toMatchObject({ state: 'PARTIAL', remaining: '15.00' });
  expect(prisma.orderRefund.create).toHaveBeenCalledWith({ data: expect.objectContaining({ fromAddress: 'merchant', toAddress: 'buyer', amount: new Prisma.Decimal(5), recordedByPublicKey: 'owner' }) });
  const locks = (prisma.$queryRaw as jest.Mock).mock.calls;
  expect(locks[0][0].join('')).toContain('pg_advisory_xact_lock');
  expect(locks[1][0].join('')).toContain('FOR UPDATE');
});
test('identical retries succeed without Horizon or another insert', async () => {
  (prisma.orderRefund.findUnique as jest.Mock).mockResolvedValue(saved());
  expect((await recordOwnerRefund(key, input)).created).toBe(false);
  expect(originalRefundTransfer).not.toHaveBeenCalled(); expect(prisma.orderRefund.create).not.toHaveBeenCalled();
});
test.each([{ amount: '6' }, { originalPaymentTxHash: 'ef'.repeat(32) }])('a reused hash with altered input fails %p', async (over) => {
  (prisma.orderRefund.findUnique as jest.Mock).mockResolvedValue(saved());
  await expect(recordOwnerRefund(key, { ...input, ...over })).rejects.toMatchObject({ status: 409 });
});
test('the cap is rechecked under the order lock after upstream verification', async () => {
  let reads = 0;
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : (++reads === 1 ? row() : row({ refunds: [saved('18')] })));
  await expect(recordOwnerRefund(key, input)).rejects.toMatchObject({ status: 409 });
  expect(prisma.orderRefund.create).not.toHaveBeenCalled();
});
test('a hash already assigned as an incoming payment is rejected', async () => {
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? { id: 'elsewhere' } : row());
  await expect(recordOwnerRefund(key, input)).rejects.toMatchObject({ status: 409 });
});
test('a shared store throttle refuses checks without Horizon requests', async () => {
  jest.useFakeTimers();
  try {
    (prisma.store.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    const refused = expect(prepareOwnerRefund(key, ORIGINAL)).rejects.toMatchObject({ status: 429 });
    await jest.advanceTimersByTimeAsync(7_000);
    await refused;
    expect(originalRefundTransfer).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});
test('a check waits for the next free slot when shopper polling holds the throttle', async () => {
  jest.useFakeTimers();
  try {
    (prisma.store.updateMany as jest.Mock).mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    const prepared = prepareOwnerRefund(key, ORIGINAL);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(await prepared).toMatchObject({ remaining: '20.00' });
    expect(prisma.store.updateMany).toHaveBeenCalledTimes(3);
  } finally { jest.useRealTimers(); }
});
test('upstream failure never inserts a refund record', async () => {
  (verifyRefundTransfer as jest.Mock).mockRejectedValue(new Error('unknown outcome'));
  await expect(recordOwnerRefund(key, input)).rejects.toThrow();
  expect(prisma.orderRefund.create).not.toHaveBeenCalled();
});
