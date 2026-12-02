/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { recordIncomingPayment } from '../paymentClaims';
jest.mock('@/lib/db/prisma', () => ({ prisma: {
  $transaction: jest.fn(), $queryRaw: jest.fn(), orderRefund: { findUnique: jest.fn() },
  order: { findFirst: jest.fn(), updateMany: jest.fn() },
} }));
const input = { orderId: 'o', storeId: 's', hash: 'ab'.repeat(32), at: new Date(), amount: '20', allowExtra: true };
beforeEach(() => {
  jest.resetAllMocks();
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : { paymentStatus: 'UNPAID', extraTxHashes: [] });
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
});
test('the extra-payment cap is rechecked inside the transaction', async () => {
  (prisma.order.findFirst as jest.Mock).mockImplementation((q) => q.where.OR ? null : { paymentStatus: 'PAID', extraTxHashes: Array(10).fill('x') });
  expect(await recordIncomingPayment(input)).toBe(false);
  expect(prisma.order.updateMany).not.toHaveBeenCalled();
});
