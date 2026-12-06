/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { recordIncomingPayment } from '../paymentClaims';
jest.mock('@/lib/db/prisma', () => ({ prisma: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), orderRefund: { findUnique: jest.fn() },
  order: { findFirst: jest.fn(), updateMany: jest.fn() },
  platformBillingPolicy: { findFirst: jest.fn() }, merchantCommission: { create: jest.fn() },
} }));
const input = { orderId: 'o', storeId: 's', hash: 'ab'.repeat(32), at: new Date(), amount: '20', allowExtra: true };
beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : {
    id: input.orderId, assetCode: 'XLM', total: new Prisma.Decimal('10'), paymentStatus: 'UNPAID', extraTxHashes: [],
  });
  (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
});
test('a refund hash cannot become an incoming payment', async () => {
  (prisma.orderRefund.findUnique as jest.Mock).mockResolvedValue({ id: 'refund' });
  expect(await recordIncomingPayment(input)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});
test('hash lock is acquired before order lock and a conditional mutation', async () => {
  expect(await recordIncomingPayment(input)).toBe('settled');
  const calls = (prisma.$queryRaw as jest.Mock).mock.calls;
  expect(calls[0][0].join('')).toContain('pg_advisory_xact_lock');
  expect(calls[1][0].join('')).toContain('FOR UPDATE');
  expect(prisma.merchantCommission.create).not.toHaveBeenCalled();
});
test('settlement records one capped commission at the policy effective when the payment arrived', async () => {
  (prisma.platformBillingPolicy.findFirst as jest.Mock).mockResolvedValue({ id: 'p', mode: 'COMMISSION', commissionBps: 250 });
  expect(await recordIncomingPayment(input)).toBe('settled');
  expect(prisma.platformBillingPolicy.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { canceledAt: null, effectiveAt: { lte: input.at } },
  }));
  expect(prisma.merchantCommission.create).toHaveBeenCalledTimes(1);
  expect(prisma.merchantCommission.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    orderId: 'o', paidTxHash: input.hash, policyId: 'p', originalFee: new Prisma.Decimal('0.25'),
  }) });
});
test('the extra-payment cap is rechecked inside the transaction', async () => {
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : { paymentStatus: 'PAID', extraTxHashes: Array(10).fill('x') });
  expect(await recordIncomingPayment(input)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});
