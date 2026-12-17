/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { listShopperOrders, MAX_SHOPPER_ORDERS, orderLabel } from '@/lib/shopper/orderHistory';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { closeLapsedIssues } from '@/lib/issues/store';

jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));
jest.mock('@/lib/issues/store', () => ({ closeLapsedIssues: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: { order: { findMany: jest.fn() } } }));

const ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const row = (over: Record<string, unknown> = {}) => ({
  number: 1, createdAt: new Date('2026-11-18T01:00:00Z'), status: 'PENDING', paymentStatus: 'UNPAID', assetCode: 'XLM', total: new Prisma.Decimal('36.5'),
  paymentMemo: 'SC-ABC234DEFG', extraTxHashes: [], issues: [], items: [{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }], ...over,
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
        number: 1, createdAt: '2026-11-18T01:00:00.000Z', status: 'PENDING', paymentStatus: 'UNPAID', payable: true, assetCode: 'XLM', total: '36.50', refunds: { payments: [], records: [] },
        items: [{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }], paidTwice: false, issueBadge: null, held: null,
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

describe('issue badges in the list', () => {
  const badge = async (issues: unknown[]) => {
    findMany.mockResolvedValue([row({ issues })]);
    return (await listShopperOrders('acc-1', 'st-a')).orders[0].issueBadge;
  };
  test('OPEN, unread, PROPOSED, CLOSED and no issue', async () => {
    expect(await badge([{ status: 'OPEN', shopperUnread: false }])).toBe('Issue open');
    expect(await badge([{ status: 'OPEN', shopperUnread: true }])).toBe('Issue · new reply');
    expect(await badge([{ status: 'PROPOSED', shopperUnread: false }])).toBe('Issue · awaiting your answer');
    expect(await badge([{ status: 'CLOSED', shopperUnread: true }])).toBeNull();
    expect(await badge([])).toBeNull();
  });
  test("each order's newest issue (latest openedAt, then id desc) is the one asked for, selecting only what is needed", async () => {
    await listShopperOrders('acc-1', 'st-a');
    expect(findMany.mock.calls[0][0].select.issues).toEqual({
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 1, select: { status: true, shopperUnread: true },
    });
  });
  test('lapsed proposals are saved closed for this account and store before the orders are read; a failure still returns the list', async () => {
    const order: string[] = [];
    (closeLapsedIssues as jest.Mock).mockImplementation(async () => { order.push('close'); });
    findMany.mockImplementation(async () => { order.push('read'); return [row()]; });
    await listShopperOrders('acc-1', 'st-a');
    expect(order).toEqual(['close', 'read']);
    expect(closeLapsedIssues).toHaveBeenCalledWith({ storeId: 'st-a', accountId: 'acc-1' }, expect.any(Date));
    (closeLapsedIssues as jest.Mock).mockRejectedValue(new Error('db'));
    expect((await listShopperOrders('acc-1', 'st-a')).orders).toHaveLength(1);
  });
  test('uses the given time', async () => {
    const t = new Date('2026-11-19T12:00:00Z');
    await listShopperOrders('acc-1', 'st-a', t);
    expect(closeLapsedIssues).toHaveBeenCalledWith({ storeId: 'st-a', accountId: 'acc-1' }, t);
  });
});
