/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { listShopperOrders, MAX_SHOPPER_ORDERS, orderLabel } from '@/lib/shopper/orderHistory';
import { settleStoreOrders } from '@/lib/stellar/settle';

jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: { order: { findMany: jest.fn() } } }));

const ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const row = (over: Record<string, unknown> = {}) => ({
  number: 1, createdAt: new Date('2026-11-18T01:00:00Z'), status: 'PENDING', paymentStatus: 'UNPAID', assetCode: 'XLM', total: new Prisma.Decimal('36.5'),
  paymentMemo: 'SC-ABC234DEFG', extraTxHashes: [], items: [{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }], ...over,
});
const findMany = prisma.order.findMany as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  findMany.mockResolvedValue([row()]);
});

describe('orderLabel', () => {
  test.each([
    [{ status: 'PENDING', paymentStatus: 'UNPAID', payable: true }, { label: 'To pay', filter: 'TO_PAY', canPay: true }],
    [{ status: 'PENDING', paymentStatus: 'UNPAID', payable: false }, { label: 'Payment arranged by store', filter: 'IN_PROGRESS', canPay: false }],
    [{ status: 'PENDING', paymentStatus: 'PAID', payable: true }, { label: 'Paid, being prepared', filter: 'IN_PROGRESS', canPay: false }],
    [{ status: 'FULFILLED', paymentStatus: 'PAID', payable: true }, { label: 'Fulfilled', filter: 'COMPLETED', canPay: false }],
    [{ status: 'FULFILLED', paymentStatus: 'UNPAID', payable: true }, { label: 'Fulfilled', filter: 'COMPLETED', canPay: false }],
    [{ status: 'CANCELLED', paymentStatus: 'UNPAID', payable: true }, { label: 'Cancelled', filter: 'CANCELLED', canPay: false }],
    [{ status: 'CANCELLED', paymentStatus: 'PAID', payable: true }, { label: 'Cancelled — refund due', filter: 'CANCELLED', canPay: false }],
  ] as const)('%o → %o', (input, expected) => expect(orderLabel(input)).toEqual(expected));
});

describe('listShopperOrders', () => {
  test("records arrived payments first, then reads only this account's orders in this store, newest first", async () => {
    const order: string[] = [];
    (settleStoreOrders as jest.Mock).mockImplementation(async () => { order.push('settle'); });
    findMany.mockImplementation(async () => { order.push('read'); return [row()]; });
    const r = await listShopperOrders('acc-1', 'st-a');
    expect(order).toEqual(['settle', 'read']);
    expect(settleStoreOrders).toHaveBeenCalledWith('st-a');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: 'st-a', accountId: 'acc-1' }, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }], take: MAX_SHOPPER_ORDERS + 1,
    }));
    expect(r).toEqual({
      truncated: false,
      orders: [{
        number: 1, createdAt: '2026-11-18T01:00:00.000Z', status: 'PENDING', paymentStatus: 'UNPAID', payable: true, assetCode: 'XLM', total: '36.50',
        items: [{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }], paidTwice: false,
      }],
    });
  });

  test('a settle failure still returns the list', async () => {
    (settleStoreOrders as jest.Mock).mockRejectedValue(new Error('horizon down'));
    expect((await listShopperOrders('acc-1', 'st-a')).orders).toHaveLength(1);
  });

  test('more than 100 orders: the newest 100, flagged as truncated', async () => {
    expect(MAX_SHOPPER_ORDERS).toBe(100);
    findMany.mockResolvedValue(Array.from({ length: 101 }, (_, i) => row({ number: 101 - i })));
    const r = await listShopperOrders('acc-1', 'st-a');
    expect(r.orders).toHaveLength(100);
    expect(r.truncated).toBe(true);
    expect(r.orders[0].number).toBe(101);
  });

  test('payable follows the order page: no memo, another asset, or USDC without an issuer is not payable online', async () => {
    findMany.mockResolvedValue([row({ number: 4, paymentMemo: null }), row({ number: 3, assetCode: 'EURC' }), row({ number: 2, assetCode: 'USDC' }), row({ number: 1 })]);
    delete process.env.STELLAR_USDC_ISSUER;
    expect((await listShopperOrders('acc-1', 'st-a')).orders.map((o) => o.payable)).toEqual([false, false, false, true]);
    process.env.STELLAR_USDC_ISSUER = ISSUER;
    findMany.mockResolvedValue([row({ assetCode: 'USDC' })]);
    expect((await listShopperOrders('acc-1', 'st-a')).orders[0].payable).toBe(true);
  });

  test('a second payment is flagged', async () => {
    findMany.mockResolvedValue([row({ paymentStatus: 'PAID', extraTxHashes: ['e1'] })]);
    expect((await listShopperOrders('acc-1', 'st-a')).orders[0].paidTwice).toBe(true);
  });
});
