/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { changeOrderStatus, listOwnerOrders } from '@/lib/ownerOrders';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  store: { findFirst: jest.fn() },
  order: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  product: { updateMany: jest.fn() },
  $transaction: jest.fn(),
} }));

const dec = (v: string) => new Prisma.Decimal(v);
const orderRow = (over: Record<string, unknown> = {}) => ({
  id: 'o1', storeId: 'st', number: 1, status: 'PENDING', assetCode: 'XLM', total: dec('5'), createdAt: new Date('2026-11-17T01:00:00Z'),
  name: '<b>Ann</b>', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St',
  items: [{ productId: 'p1', name: 'Mug', quantity: 2, unitPrice: dec('2.5') }, { productId: null, name: 'Gone', quantity: 1, unitPrice: dec('0') }],
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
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

describe('changeOrderStatus', () => {
  beforeEach(() => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  });
  test('fulfil moves a pending order to FULFILLED and returns no stock', async () => {
    const view = await changeOrderStatus('OWNER', 1, 'fulfill');
    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { number: 1, store: { user: { publicKey: 'OWNER' } } } }));
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'FULFILLED' } });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
    expect(view.status).toBe('FULFILLED');
  });
  test("cancel moves it to CANCELLED and increments each item's product stock, skipping a deleted product", async () => {
    const view = await changeOrderStatus('OWNER', 1, 'cancel');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'CANCELLED' } });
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
