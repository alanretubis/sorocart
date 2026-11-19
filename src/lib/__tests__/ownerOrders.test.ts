/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { changeOrderStatus, listOwnerOrders } from '@/lib/ownerOrders';
import { settleStoreOrders } from '@/lib/stellar/settle';

jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {
  store: { findFirst: jest.fn() },
  order: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  product: { updateMany: jest.fn() },
  discountCode: { updateMany: jest.fn() },
  $transaction: jest.fn(),
} }));

const dec = (v: string) => new Prisma.Decimal(v);
const orderRow = (over: Record<string, unknown> = {}) => ({
  id: 'o1', storeId: 'st', number: 1, status: 'PENDING', assetCode: 'XLM', total: dec('5'), createdAt: new Date('2026-11-17T01:00:00Z'),
  name: '<b>Ann</b>', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St',
  paymentMemo: 'SC-ABC234DEFG', paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null,
  items: [{ productId: 'p1', name: 'Mug', quantity: 2, unitPrice: dec('2.5') }, { productId: null, name: 'Gone', quantity: 1, unitPrice: dec('0') }],
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet' });
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (prisma.store.findFirst as jest.Mock).mockResolvedValue({ id: 'st' });
});

describe('listOwnerOrders', () => {
  test("lists the owner's orders newest first with formatted amounts and plain contact details", async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow()]);
    (prisma.order.count as jest.Mock).mockResolvedValue(1);
    const r = await listOwnerOrders('OWNER');
    expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { user: { publicKey: 'OWNER' } } }));
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: 'st' }, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }], take: 201,
    }));
    expect(r.orders[0]).toMatchObject({
      number: 1, status: 'PENDING', assetCode: 'XLM', total: '5.00', createdAt: '2026-11-17T01:00:00.000Z',
      name: '<b>Ann</b>', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St',
      items: [{ name: 'Mug', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' }, { name: 'Gone', quantity: 1, unitPrice: '0.00', lineTotal: '0.00' }],
    });
    expect(r).toMatchObject({ pendingCount: 1, truncated: false });
  });
  test('counts all pending orders and flags truncation beyond 200', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue(Array.from({ length: 201 }, (_, i) => orderRow({ id: `o${i}`, number: 201 - i })));
    (prisma.order.count as jest.Mock).mockResolvedValue(150);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders).toHaveLength(200);
    expect(r).toMatchObject({ pendingCount: 150, truncated: true });
    expect(prisma.order.count).toHaveBeenCalledWith({ where: { storeId: 'st', status: 'PENDING' } });
  });
  test('a wallet with no store gets an empty list and reads no orders', async () => {
    (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
    expect(await listOwnerOrders('NEW')).toEqual({ orders: [], pendingCount: 0, truncated: false });
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });
});

describe('payment fields in the owner list', () => {
  beforeEach(() => { (prisma.order.count as jest.Mock).mockResolvedValue(0); });
  test('includes the delivery pin as numbers, or null without one (or with half of one)', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 3, deliveryLat: dec('10.3157'), deliveryLng: dec('123.8854') }),
      orderRow({ number: 2 }),
      orderRow({ number: 1, deliveryLat: dec('10'), deliveryLng: null }),
    ]);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders.map((o) => o.location)).toEqual([{ lat: 10.3157, lng: 123.8854 }, null, null]);
  });
  test('includes extra payments (refund due), or none', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow({ number: 2, paymentStatus: 'PAID', paidTxHash: 'p', extraTxHashes: ['e1'] }), orderRow({ number: 1 })]);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders.map((o) => o.extraTxHashes)).toEqual([['e1'], []]);
  });
  test('includes the payment status, paid time and transaction hash, and whether it is payable', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 2, paymentStatus: 'PAID', paidAt: new Date('2026-11-17T02:00:00Z'), paidTxHash: 'abc123' }),
      orderRow({ number: 1 }),
    ]);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders[0]).toMatchObject({ paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', paidTxHash: 'abc123', payable: true });
    expect(r.orders[1]).toMatchObject({ paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, payable: true });
  });
  test('an order with no memo, another asset code, or paid before payments were disabled reads as expected', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 3, paymentMemo: null }), orderRow({ number: 2, assetCode: 'EURC' }), orderRow({ number: 1, assetCode: 'USDC' }),
    ]);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders.map((o) => o.payable)).toEqual([false, false, false]); // USDC has no configured issuer in this test
  });
  test('settles the store before the orders are read', async () => {
    const calls: string[] = [];
    (settleStoreOrders as jest.Mock).mockImplementation(async () => { calls.push('settle'); });
    (prisma.order.findMany as jest.Mock).mockImplementation(async () => { calls.push('read'); return []; });
    await listOwnerOrders('OWNER');
    expect(calls).toEqual(['settle', 'read']);
    expect(settleStoreOrders).toHaveBeenCalledWith('st');
  });
  test('a settle failure still returns the list', async () => {
    (settleStoreOrders as jest.Mock).mockRejectedValue(new Error('boom'));
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow()]);
    expect((await listOwnerOrders('OWNER')).orders).toHaveLength(1);
  });
  test('no settle for a wallet without a store', async () => {
    (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
    await listOwnerOrders('NEW');
    expect(settleStoreOrders).not.toHaveBeenCalled();
  });
});

describe('changeOrderStatus', () => {
  beforeEach(() => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  });
  test('fulfil moves a pending order to FULFILLED and returns no stock', async () => {
    const view = await changeOrderStatus('OWNER', 1, 'fulfill');
    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { number: 1, store: { user: { publicKey: 'OWNER' } } } }));
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'FULFILLED', statusChangedAt: expect.any(Date) } });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
    expect(view.status).toBe('FULFILLED');
  });
  test("cancel moves it to CANCELLED and increments each item's product stock, skipping a deleted product", async () => {
    const view = await changeOrderStatus('OWNER', 1, 'cancel');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) } });
    expect(prisma.product.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.product.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', storeId: 'st' }, data: { inventory: { increment: 2 } } });
    expect(view.status).toBe('CANCELLED');
  });
  test('a non-pending order is a 409 and nothing changes', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow({ status: 'FULFILLED' }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('OWNER', 1, 'cancel')).rejects.toMatchObject({ status: 409, message: 'Only pending orders can be changed.' });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });
  test('when a rival won the conditional update (no row changed) there is a 409 and no stock is returned', async () => {
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('OWNER', 1, 'cancel')).rejects.toMatchObject({ status: 409 });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });
  test.each([['fulfill' as const], ['cancel' as const]])('%s sets statusChangedAt to now in the same conditional update as the status', async (action) => {
    jest.useFakeTimers({ now: new Date('2026-11-19T12:00:00Z') });
    try {
      await changeOrderStatus('OWNER', 1, action);
    } finally { jest.useRealTimers(); }
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(1);
    expect((prisma.order.updateMany as jest.Mock).mock.calls[0][0]).toEqual({
      where: { id: 'o1', status: 'PENDING' }, data: { status: action === 'fulfill' ? 'FULFILLED' : 'CANCELLED', statusChangedAt: new Date('2026-11-19T12:00:00Z') },
    });
  });
  test('a refused (409) change writes statusChangedAt only through the conditional update that matched nothing', async () => {
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('OWNER', 1, 'fulfill')).rejects.toMatchObject({ status: 409 });
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(1);
    expect((prisma.order.updateMany as jest.Mock).mock.calls[0][0].where).toEqual({ id: 'o1', status: 'PENDING' });
  });
  test("an unknown number or another owner's order is a 404 and changes nothing", async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(changeOrderStatus('OTHER', 1, 'fulfill')).rejects.toMatchObject({ status: 404, message: 'Order not found' });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
  test.each([[0], [-1], [1.5], [NaN], [2 ** 31]])('number %p is a 404 without touching the database', async (n) => {
    await expect(changeOrderStatus('OWNER', n, 'fulfill')).rejects.toMatchObject({ status: 404 });
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });
});

describe('discounted orders', () => {
  const discounted = (over: Record<string, unknown> = {}) => orderRow({
    subtotal: dec('5'), total: dec('4.5'), discountCodeId: 'dc-1', discountCode: 'SUMMER10', discountAmount: dec('0.5'), ...over,
  });
  test('the list shows the subtotal and the discount, or the total and no discount for a full-price order', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([discounted({ number: 2 }), orderRow({ number: 1 })]);
    (prisma.order.count as jest.Mock).mockResolvedValue(0);
    const r = await listOwnerOrders('OWNER');
    expect(r.orders[0]).toMatchObject({ subtotal: '5.00', total: '4.50', discount: { code: 'SUMMER10', amount: '0.50' } });
    expect(r.orders[1]).toMatchObject({ subtotal: '5.00', total: '5.00', discount: null });
  });
  test('cancel gives the use back once, in the same transaction, never below 0', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.discountCode.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    const view = await changeOrderStatus('OWNER', 1, 'cancel');
    expect(prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.discountCode.updateMany).toHaveBeenCalledWith({ where: { id: 'dc-1', storeId: 'st', usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(view).toMatchObject({ status: 'CANCELLED', discount: { code: 'SUMMER10', amount: '0.50' } });
  });
  test('a second cancel is the existing 409 and gives nothing back', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted({ status: 'CANCELLED' }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('OWNER', 1, 'cancel')).rejects.toMatchObject({ status: 409, message: 'Only pending orders can be changed.' });
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
  test('fulfilling a discounted order keeps the use', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    await changeOrderStatus('OWNER', 1, 'fulfill');
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
  test('cancelling an order whose code was deleted (no id left) gives nothing back', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted({ discountCodeId: null }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    await changeOrderStatus('OWNER', 1, 'cancel');
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
});
