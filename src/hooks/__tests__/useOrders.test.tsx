import { renderHook, act, waitFor } from '@testing-library/react';
import { useOrders } from '@/hooks/useOrders';
import type { OwnerOrderView } from '@/lib/ownerOrders';

const order = (number: number, status: OwnerOrderView['status'] = 'PENDING'): OwnerOrderView => ({
  number, status, createdAt: '2026-11-17T00:00:00.000Z', assetCode: 'XLM', total: '5.00', subtotal: '5.00', discount: null, name: 'Ann', email: 'a@b.co', phone: '+63 917 123 4567', address: '1 St', location: null, extraTxHashes: [],
  payable: false, paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, issue: null,
  items: [{ name: 'Mug', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' }],
});
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

test('loads orders for the wallet and clears them when the wallet changes', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(2), order(1)], pendingCount: 2, truncated: false }));
  let key: string | null = 'A';
  const { result, rerender } = renderHook(() => useOrders(key));
  expect(result.current.isLoading).toBe(true);
  await waitFor(() => expect(result.current.orders).toHaveLength(2));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/orders', expect.anything());
  expect(result.current).toMatchObject({ pendingCount: 2, truncated: false, isLoading: false, error: null });
  key = null;
  rerender();
  await waitFor(() => expect(result.current.orders).toEqual([]));
  expect(result.current.isLoading).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('a failed load reports an error and keeps the list empty', async () => {
  fetchMock.mockImplementationOnce(() => json(500, { error: 'Internal Server Error' }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.error).toBe("Couldn't load your orders."));
  expect(result.current.orders).toEqual([]);
});

test('fulfil patches the order, replaces it and lowers the pending count', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(2), order(1)], pendingCount: 2, truncated: false }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(2));
  fetchMock.mockImplementationOnce(() => json(200, { order: order(2, 'FULFILLED') }));
  await act(() => result.current.fulfill(2));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/store/orders/2', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ action: 'fulfill' }) }));
  expect(result.current.orders.map((o) => [o.number, o.status])).toEqual([[2, 'FULFILLED'], [1, 'PENDING']]);
  expect(result.current.pendingCount).toBe(1);
});

test('cancel does the same with the cancel action', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(1));
  fetchMock.mockImplementationOnce(() => json(200, { order: order(1, 'CANCELLED') }));
  await act(() => result.current.cancel(1));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/store/orders/1', expect.objectContaining({ body: JSON.stringify({ action: 'cancel' }) }));
  expect(result.current.orders[0].status).toBe('CANCELLED');
  expect(result.current.pendingCount).toBe(0);
});

test('a rejected change keeps the list and rejects with the server message', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(1));
  fetchMock.mockImplementationOnce(() => json(409, { error: 'Only pending orders can be changed.' }));
  await act(async () => { await expect(result.current.cancel(1)).rejects.toThrow('Only pending orders can be changed.'); });
  expect(result.current.orders[0].status).toBe('PENDING');
  expect(result.current.pendingCount).toBe(1);
});

test('a 401 raises the session-expired event', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(1));
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  fetchMock.mockImplementationOnce(() => json(401, {}));
  await act(async () => { await expect(result.current.fulfill(1)).rejects.toThrow(); });
  expect(expired).toHaveBeenCalled();
  window.removeEventListener('sorocart-session-expired', expired);
});

test("a change that finishes after the wallet changed does not touch the new wallet's list", async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false }));
  let key = 'A';
  const { result, rerender } = renderHook(() => useOrders(key));
  await waitFor(() => expect(result.current.orders).toHaveLength(1));
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.fulfill(1); });
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(7)], pendingCount: 1, truncated: false }));
  key = 'B';
  rerender();
  await waitFor(() => expect(result.current.orders[0]?.number).toBe(7));
  await act(async () => { release({ ok: true, status: 200, json: () => Promise.resolve({ order: order(1, 'FULFILLED') }) } as Response); await pending; });
  expect(result.current.orders.map((o) => [o.number, o.status])).toEqual([[7, 'PENDING']]);
  expect(result.current.pendingCount).toBe(1);
});

test('carries the issue counts, 0 when missing', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false, issueCount: 3, unreadIssueCount: 2 }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(1));
  expect(result.current).toMatchObject({ issueCount: 3, unreadIssueCount: 2 });
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order(1)], pendingCount: 1, truncated: false }));
  const other = renderHook(() => useOrders('B'));
  await waitFor(() => expect(other.result.current.orders).toHaveLength(1));
  expect(other.result.current).toMatchObject({ issueCount: 0, unreadIssueCount: 0 });
});

test('markIssueRead clears that order\'s unread flag and lowers the unread count once', async () => {
  const unread = { ...order(2), issue: { status: 'OPEN' as const, closeReason: null, reason: 'REFUND' as const, unread: true } };
  fetchMock.mockImplementationOnce(() => json(200, { orders: [unread, order(1)], pendingCount: 2, truncated: false, issueCount: 1, unreadIssueCount: 1 }));
  const { result } = renderHook(() => useOrders('A'));
  await waitFor(() => expect(result.current.orders).toHaveLength(2));
  act(() => { result.current.markIssueRead(2); });
  expect(result.current.orders[0].issue).toMatchObject({ status: 'OPEN', unread: false });
  expect(result.current.unreadIssueCount).toBe(0);
  act(() => { result.current.markIssueRead(2); });
  expect(result.current.unreadIssueCount).toBe(0);
  expect(result.current.orders[1].issue).toBeNull();
});
