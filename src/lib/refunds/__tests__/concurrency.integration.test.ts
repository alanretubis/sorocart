/** @jest-environment node */
// Opt in only after explicit authorization to write the isolated sorocart_test database.
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { originalRefundTransfer, verifyRefundTransfer } from '@/lib/stellar/refundEvidence';
import { recordIncomingPayment } from '@/lib/stellar/paymentClaims';
import { recordOwnerRefund } from '../store';

jest.mock('@/lib/db/prisma', () => {
  const value = process.env.REFUND_DB_TEST_URL;
  if (!value) return { prisma: {} };
  const { PrismaClient } = jest.requireActual('@prisma/client');
  const { assertTestDatabaseUrl } = jest.requireActual('../../../../tests/e2e/helpers/test-db-url');
  return { prisma: new PrismaClient({ datasources: { db: { url: assertTestDatabaseUrl(value) } } }) };
});
jest.mock('@/lib/stellar/refundEvidence', () => ({ originalRefundTransfer: jest.fn(), verifyRefundTransfer: jest.fn() }));
const suite = process.env.REFUND_DB_TEST_URL ? describe : describe.skip;

suite('refund concurrency on real PostgreSQL (guarded opt-in)', () => {
  const publicKey = `REFUND-RACE-${randomBytes(12).toString('hex')}`;
  const incoming = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')];
  let storeId: string; const orderIds: string[] = [];
  beforeAll(async () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
    const user = await prisma.user.create({ data: { publicKey } });
    const store = await prisma.store.create({ data: { userId: user.id, layout: [], theme: {} } }); storeId = store.id;
    const shopper = await prisma.shopperAccount.create({ data: { storeId, email: `${publicKey}@example.test` } });
    for (let i = 0; i < 3; i++) {
      const order = await prisma.order.create({ data: {
        storeId, accountId: shopper.id, number: i + 1, assetCode: 'XLM', total: '20', name: 'Race test', email: shopper.email, phone: 'test', address: 'test',
        paymentStatus: i < 2 ? 'PAID' : 'UNPAID', paymentMemo: `SC-${publicKey}-${i}`, paidTxHash: incoming[i] ?? null, paidAmount: i < 2 ? '20' : null,
      } }); orderIds.push(order.id);
    }
    // Let competing requests reach the real transaction boundary. Ledger/rate checks have separate tests.
    jest.spyOn(prisma.store, 'updateMany').mockResolvedValue({ count: 1 });
    (originalRefundTransfer as jest.Mock).mockImplementation(async (order, hash) => ({
      hash, operationId: hash === incoming[0] ? '1001' : '1002', ledger: 1, from: 'buyer', to: 'merchant', assetCode: 'XLM', assetIssuer: null,
      amount: new Prisma.Decimal(20), memo: order.paymentMemo, at: new Date(),
    }));
    (verifyRefundTransfer as jest.Mock).mockImplementation(async (original, hash, amount) => ({
      ...original, hash, operationId: BigInt(`0x${hash}`).toString(), ledger: 2, from: 'merchant', to: 'buyer', amount,
    }));
  });
  beforeEach(async () => { await prisma.orderRefund.deleteMany({ where: { orderId: { in: orderIds } } }); });
  afterAll(async () => {
    jest.restoreAllMocks();
    if (storeId) {
      await prisma.orderRefund.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      await prisma.shopperAccount.deleteMany({ where: { storeId } });
      await prisma.store.delete({ where: { id: storeId } });
      await prisma.user.delete({ where: { publicKey } });
    }
    await prisma.$disconnect();
  });
  const request = (number: number, hash: string, amount = '12') => recordOwnerRefund({ storeId, wallet: publicKey, number }, { originalPaymentTxHash: incoming[number - 1], txHash: hash, amount });
  test('two different refunds cannot exceed a remaining balance', async () => {
    const results = await Promise.allSettled([request(1, randomBytes(32).toString('hex')), request(1, randomBytes(32).toString('hex'))]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rows = await prisma.orderRefund.findMany({ where: { orderId: orderIds[0] } });
    expect(rows).toHaveLength(1); expect(rows[0].amount.toFixed()).toBe('12');
  });
  test('one refund hash cannot be assigned to two orders', async () => {
    const hash = randomBytes(32).toString('hex');
    const results = await Promise.allSettled([request(1, hash), request(2, hash)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.orderRefund.count({ where: { refundTxHash: hash } })).toBe(1);
  });
  test('identical concurrent submissions record the amount exactly once', async () => {
    const hash = randomBytes(32).toString('hex');
    const results = await Promise.all([request(1, hash), request(1, hash)]);
    expect(results.map((r) => r.created).sort()).toEqual([false, true]);
    expect(await prisma.orderRefund.count({ where: { refundTxHash: hash } })).toBe(1);
  });
  test('refund registration and incoming settlement cannot both claim one hash', async () => {
    const hash = randomBytes(32).toString('hex');
    const results = await Promise.allSettled([
      request(1, hash), recordIncomingPayment({ orderId: orderIds[2], storeId, hash, amount: '20', at: new Date(), allowExtra: false }),
    ]);
    const refund = await prisma.orderRefund.count({ where: { refundTxHash: hash } });
    const payment = await prisma.order.count({ where: { paidTxHash: hash } });
    expect(refund + payment).toBe(1);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
  });
});
