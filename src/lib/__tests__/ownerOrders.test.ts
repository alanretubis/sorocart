/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { changeOrderStatus, listOwnerOrders } from '@/lib/ownerOrders';
import { decide, refreshHeldPayment } from '@/lib/escrow/held';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { closeLapsedIssues, ownerIssueCounts } from '@/lib/issues/store';

jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));
jest.mock('@/lib/issues/store', () => ({ closeLapsedIssues: jest.fn(), ownerIssueCounts: jest.fn() }));
jest.mock('@/lib/escrow/held', () => ({ decide: jest.fn(), refreshHeldPayment: jest.fn(async () => undefined), refreshHeldPayments: jest.fn(async () => undefined) }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {
  order: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  product: { updateMany: jest.fn() },
  discountCode: { updateMany: jest.fn() },
  heldPayment: { updateMany: jest.fn(), findUnique: jest.fn() },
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
  (ownerIssueCounts as jest.Mock).mockResolvedValue({ unread: 0, open: 0 });
});

describe('listOwnerOrders', () => {
  test("lists the owner's orders newest first with formatted amounts and plain contact details", async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow()]);
    (prisma.order.count as jest.Mock).mockResolvedValue(1);
    const r = await listOwnerOrders('st');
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
    (prisma.order.findMany as jest.Mock).mockResolvedValueOnce(Array.from({ length: 201 }, (_, i) => orderRow({ id: `o${i}`, number: 201 - i }))).mockResolvedValue([]);
    (prisma.order.count as jest.Mock).mockResolvedValue(150);
    const r = await listOwnerOrders('st');
    expect(r.orders).toHaveLength(200);
    expect(r).toMatchObject({ pendingCount: 150, truncated: true });
    expect(prisma.order.count).toHaveBeenCalledWith({ where: { storeId: 'st', status: 'PENDING' } });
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
    const r = await listOwnerOrders('st');
    expect(r.orders.map((o) => o.location)).toEqual([{ lat: 10.3157, lng: 123.8854 }, null, null]);
  });
  test('includes extra payments (refund due), or none', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow({ number: 2, paymentStatus: 'PAID', paidTxHash: 'p', extraTxHashes: ['e1'] }), orderRow({ number: 1 })]);
    const r = await listOwnerOrders('st');
    expect(r.orders.map((o) => o.extraTxHashes)).toEqual([['e1'], []]);
  });
  test('includes the payment status, paid time and transaction hash, and whether it is payable', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 2, paymentStatus: 'PAID', paidAt: new Date('2026-11-17T02:00:00Z'), paidTxHash: 'abc123' }),
      orderRow({ number: 1 }),
    ]);
    const r = await listOwnerOrders('st');
    expect(r.orders[0]).toMatchObject({ paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', paidTxHash: 'abc123', payable: true });
    expect(r.orders[1]).toMatchObject({ paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, payable: true });
  });
  test('an order with no memo, another asset code, or paid before payments were disabled reads as expected', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 3, paymentMemo: null }), orderRow({ number: 2, assetCode: 'EURC' }), orderRow({ number: 1, assetCode: 'USDC' }),
    ]);
    const r = await listOwnerOrders('st');
    expect(r.orders.map((o) => o.payable)).toEqual([false, false, false]); // USDC has no configured issuer in this test
  });
  test('settles the store before the orders are read', async () => {
    const calls: string[] = [];
    (settleStoreOrders as jest.Mock).mockImplementation(async () => { calls.push('settle'); });
    (prisma.order.findMany as jest.Mock).mockImplementation(async () => { calls.push('read'); return []; });
    await listOwnerOrders('st');
    expect(calls).toEqual(['settle', 'read']);
    expect(settleStoreOrders).toHaveBeenCalledWith('st');
  });
  test('a settle failure still returns the list', async () => {
    (settleStoreOrders as jest.Mock).mockRejectedValue(new Error('boom'));
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow()]);
    expect((await listOwnerOrders('st')).orders).toHaveLength(1);
  });
});

describe('changeOrderStatus', () => {
  beforeEach(() => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  });
  test('fulfil moves a pending order to FULFILLED and returns no stock', async () => {
    const view = await changeOrderStatus('st', 1, 'fulfill');
    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { number: 1, storeId: 'st' } }));
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'FULFILLED', statusChangedAt: expect.any(Date) } });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
    expect(view.status).toBe('FULFILLED');
  });
  test("cancel moves it to CANCELLED and increments each item's product stock, skipping a deleted product", async () => {
    const view = await changeOrderStatus('st', 1, 'cancel');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PENDING' }, data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) } });
    expect(prisma.product.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.product.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', storeId: 'st' }, data: { inventory: { increment: 2 } } });
    expect(view.status).toBe('CANCELLED');
  });
  test('a non-pending order is a 409 and nothing changes', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow({ status: 'FULFILLED' }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('st', 1, 'cancel')).rejects.toMatchObject({ status: 409, message: 'Only pending orders can be changed.' });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });
  test('when a rival won the conditional update (no row changed) there is a 409 and no stock is returned', async () => {
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('st', 1, 'cancel')).rejects.toMatchObject({ status: 409 });
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });
  test.each([['fulfill' as const], ['cancel' as const]])('%s sets statusChangedAt to now in the same conditional update as the status', async (action) => {
    jest.useFakeTimers({ now: new Date('2026-11-19T12:00:00Z') });
    try {
      await changeOrderStatus('st', 1, action);
    } finally { jest.useRealTimers(); }
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(1);
    expect((prisma.order.updateMany as jest.Mock).mock.calls[0][0]).toEqual({
      where: { id: 'o1', status: 'PENDING' }, data: { status: action === 'fulfill' ? 'FULFILLED' : 'CANCELLED', statusChangedAt: new Date('2026-11-19T12:00:00Z') },
    });
  });
  test('a refused (409) change writes statusChangedAt only through the conditional update that matched nothing', async () => {
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('st', 1, 'fulfill')).rejects.toMatchObject({ status: 409 });
    expect(prisma.order.updateMany).toHaveBeenCalledTimes(1);
    expect((prisma.order.updateMany as jest.Mock).mock.calls[0][0].where).toEqual({ id: 'o1', status: 'PENDING' });
  });
  test("an unknown number or another owner's order is a 404 and changes nothing", async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(changeOrderStatus('other-store', 1, 'fulfill')).rejects.toMatchObject({ status: 404, message: 'Order not found' });
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
  test.each([[0], [-1], [1.5], [NaN], [2 ** 31]])('number %p is a 404 without touching the database', async (n) => {
    await expect(changeOrderStatus('st', n, 'fulfill')).rejects.toMatchObject({ status: 404 });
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
    const r = await listOwnerOrders('st');
    expect(r.orders[0]).toMatchObject({ subtotal: '5.00', total: '4.50', discount: { code: 'SUMMER10', amount: '0.50' } });
    expect(r.orders[1]).toMatchObject({ subtotal: '5.00', total: '5.00', discount: null });
  });
  test('cancel gives the use back once, in the same transaction, never below 0', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.discountCode.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    const view = await changeOrderStatus('st', 1, 'cancel');
    expect(prisma.discountCode.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.discountCode.updateMany).toHaveBeenCalledWith({ where: { id: 'dc-1', storeId: 'st', usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(view).toMatchObject({ status: 'CANCELLED', discount: { code: 'SUMMER10', amount: '0.50' } });
  });
  test('a second cancel is the existing 409 and gives nothing back', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted({ status: 'CANCELLED' }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(changeOrderStatus('st', 1, 'cancel')).rejects.toMatchObject({ status: 409, message: 'Only pending orders can be changed.' });
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
  test('fulfilling a discounted order keeps the use', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted());
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    await changeOrderStatus('st', 1, 'fulfill');
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
  test('cancelling an order whose code was deleted (no id left) gives nothing back', async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(discounted({ discountCodeId: null }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    await changeOrderStatus('st', 1, 'cancel');
    expect(prisma.discountCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('issues in the owner list', () => {
  const NEWEST = { orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 1, select: { status: true, closeReason: true, reason: true, ownerUnread: true } };
  const open = { status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', ownerUnread: true };
  const many = (n: number) => Array.from({ length: n }, (_, i) => orderRow({ id: `o${i}`, number: 1000 - i, createdAt: new Date(Date.UTC(2026, 10, 18) - i * 60000) }));
  beforeEach(() => { (prisma.order.count as jest.Mock).mockResolvedValue(0); });

  test("each order carries its newest issue (status, close reason, reason, the owner's unread flag), or null", async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([
      orderRow({ number: 3, issues: [open] }),
      orderRow({ number: 2, issues: [{ status: 'CLOSED', closeReason: 'WITHDRAWN', reason: 'REFUND', ownerUnread: false }] }),
      orderRow({ number: 1 }),
    ]);
    const r = await listOwnerOrders('st');
    expect(r.orders.map((o) => o.issue)).toEqual([
      { status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', unread: true },
      { status: 'CLOSED', closeReason: 'WITHDRAWN', reason: 'REFUND', unread: false },
      null,
    ]);
    const include = (prisma.order.findMany as jest.Mock).mock.calls[0][0].include;
    expect(include.issues).toEqual(NEWEST);
  });

  test('lapsed proposals are saved closed for this store before the orders are read; a failure still returns the list', async () => {
    const calls: string[] = [];
    (closeLapsedIssues as jest.Mock).mockImplementation(async () => { calls.push('close'); });
    (prisma.order.findMany as jest.Mock).mockImplementation(async () => { calls.push('read'); return [orderRow()]; });
    const now = new Date('2026-11-19T12:00:00Z');
    await listOwnerOrders('st', now);
    expect(calls).toEqual(['close', 'read']);
    expect(closeLapsedIssues).toHaveBeenCalledWith({ storeId: 'st' }, now);
    expect(ownerIssueCounts).toHaveBeenCalledWith('st', now);
    (closeLapsedIssues as jest.Mock).mockRejectedValue(new Error('db'));
    expect((await listOwnerOrders('st')).orders).toHaveLength(1);
  });

  test('beyond 200 orders, an older order with a non-closed issue is added; a closed one is not asked for; newest first; truncated stays true', async () => {
    const newest = many(201);
    const old = orderRow({ id: 'old', number: 5, createdAt: new Date('2026-01-01T00:00:00Z'), issues: [open] });
    (prisma.order.findMany as jest.Mock).mockResolvedValueOnce(newest).mockResolvedValueOnce([old]);
    (prisma.order.count as jest.Mock).mockResolvedValue(7);
    const r = await listOwnerOrders('st');
    const extra = (prisma.order.findMany as jest.Mock).mock.calls[1][0];
    expect(extra.where).toEqual({
      storeId: 'st', id: { notIn: newest.slice(0, 200).map((o) => o.id) }, issues: { some: { status: { in: ['OPEN', 'PROPOSED'] } } },
    });
    expect(extra.include.issues).toEqual(NEWEST);
    expect(r.orders).toHaveLength(201);
    expect(r.orders[0].number).toBe(1000);
    expect(r.orders[200].number).toBe(5);
    expect(r.orders.map((o) => o.createdAt)).toEqual([...r.orders.map((o) => o.createdAt)].sort().reverse());
    expect(r.truncated).toBe(true);
    expect(prisma.order.count).toHaveBeenCalledWith({ where: { storeId: 'st', issues: { some: { status: { in: ['OPEN', 'PROPOSED'] } } } } });
    expect(r.issueCount).toBe(7);
  });

  test('a 201st order that is itself a non-closed-issue order is kept once', async () => {
    const newest = many(201).map((o, i) => (i === 200 ? { ...o, issues: [open] } : o));
    (prisma.order.findMany as jest.Mock).mockResolvedValueOnce(newest).mockResolvedValueOnce([newest[200]]);
    const r = await listOwnerOrders('st');
    expect(r.orders.filter((o) => o.number === newest[200].number)).toHaveLength(1);
    expect(r.orders).toHaveLength(201);
  });

  test('with 200 orders or fewer there is no second order query', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue(many(200));
    expect((await listOwnerOrders('st')).truncated).toBe(false);
    expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
  });

  test('issueCount counts orders with a non-closed issue; unreadIssueCount is ownerIssueCounts().unread', async () => {
    (prisma.order.findMany as jest.Mock).mockResolvedValue([orderRow()]);
    (prisma.order.count as jest.Mock).mockImplementation(async ({ where }) => (where.issues ? 4 : 9));
    (ownerIssueCounts as jest.Mock).mockResolvedValue({ unread: 2, open: 4 });
    const r = await listOwnerOrders('st');
    expect(r).toMatchObject({ pendingCount: 9, issueCount: 4, unreadIssueCount: 2 });
  });
});

describe('an order whose payment is held', () => {
  const heldPayment = { status: 'HELD', intent: null, contractId: 'C1', releaseAfter: null, payoutTxHash: null };
  beforeEach(() => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(orderRow({ heldPayment, paymentMemo: null, paymentStatus: 'PAID' }));
    (prisma.order.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.heldPayment.findUnique as jest.Mock).mockResolvedValue(heldPayment);
  });
  test('cancelling sends the money back', async () => {
    (prisma.heldPayment.findUnique as jest.Mock).mockResolvedValue({ ...heldPayment, intent: 'REFUND' });
    expect((await changeOrderStatus('st', 1, 'cancel')).held).toMatchObject({ state: 'SENDING_BACK' });
    expect(decide).toHaveBeenCalledWith(prisma, 'o1', 'REFUND');
    expect(refreshHeldPayment).toHaveBeenCalledWith('o1');
  });
  test('fulfilling starts the 14 days and decides nothing', async () => {
    await changeOrderStatus('st', 1, 'fulfill');
    const { data } = (prisma.heldPayment.updateMany as jest.Mock).mock.calls[0][0];
    expect(Math.round((data.releaseAfter.getTime() - Date.now()) / 86_400_000)).toBe(14);
    expect(decide).not.toHaveBeenCalled();
  });
});
