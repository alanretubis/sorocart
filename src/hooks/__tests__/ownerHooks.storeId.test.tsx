import { act, renderHook, waitFor } from '@testing-library/react';
import { useProducts } from '@/hooks/useProducts';
import { useOrders } from '@/hooks/useOrders';
import { useIssueCount } from '@/hooks/useIssueCount';
import { usePaymentSettings } from '@/hooks/usePaymentSettings';
import { useStorePublish } from '@/hooks/useStorePublish';
import { useContactSubmissionCount } from '@/hooks/useContactSubmissionCount';
import { useNewsletterSubscriberCount } from '@/hooks/useNewsletterSubscriberCount';

// Every owner hook names the selected store: reads in the query, writes in the JSON body.
const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(body) } as unknown as Response);
let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn((url: string) => {
    if (url.includes('/products')) return json({ products: [{ id: 'p1', name: 'Mug' }], product: { id: 'p2', name: 'Cup' } });
    if (url.includes('/orders')) return json({ orders: [], pendingCount: 0, truncated: false, order: { number: 1, status: 'FULFILLED' } });
    if (url.includes('/issues')) return json({ unread: 1, open: 1 });
    if (url.includes('/payment-settings')) return json({ address: 'GADDR', isDefault: true, warnings: [] });
    if (url.includes('/published')) return json({ publishedAt: null });
    return json({ count: 3 });
  });
  global.fetch = fetchMock;
});
const body = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

test('useProducts reads the store\'s own list and sends its storeId with every write', async () => {
  const { result } = renderHook(() => useProducts('GOWNER', false, 's-2'));
  await waitFor(() => expect(result.current.products).toHaveLength(1));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/products?storeId=s-2', expect.anything());
  await act(() => result.current.addProduct({ name: 'Cup', priceAmount: 1 } as never));
  expect(body(fetchMock.mock.calls.at(-1)!)).toMatchObject({ storeId: 's-2', name: 'Cup' });
  await act(() => result.current.updateProduct('p1', { name: 'Big mug' }));
  expect(body(fetchMock.mock.calls.at(-1)!)).toEqual({ name: 'Big mug', storeId: 's-2' });
  await act(() => result.current.removeProduct('p1'));
  expect(fetchMock.mock.calls.at(-1)).toEqual(['/api/store/products/p1', expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ storeId: 's-2' }) })]);
});

test('useProducts drops one store\'s products at once when the store changes', async () => {
  let storeId = 's-1';
  const { result, rerender } = renderHook(() => useProducts('GOWNER', false, storeId));
  await waitFor(() => expect(result.current.products).toHaveLength(1));
  fetchMock.mockImplementation(() => new Promise(() => undefined));
  storeId = 's-2';
  rerender();
  expect(result.current.products).toEqual([]);
  expect(result.current.isLoading).toBe(true);
});

test('useOrders reads and changes the store\'s orders', async () => {
  const { result } = renderHook(() => useOrders('GOWNER', 's-2'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/orders?storeId=s-2', expect.anything());
  await act(() => result.current.fulfill(1));
  expect(body(fetchMock.mock.calls.at(-1)!)).toEqual({ action: 'fulfill', storeId: 's-2' });
});

test('useIssueCount counts the store\'s issues', async () => {
  const { result } = renderHook(() => useIssueCount('GOWNER', 's-2'));
  await waitFor(() => expect(result.current.unread).toBe(1));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/issues?storeId=s-2', expect.anything());
});

test('usePaymentSettings reads and saves the store\'s address', async () => {
  const { result } = renderHook(() => usePaymentSettings('GOWNER', 's-2'));
  await waitFor(() => expect(result.current.settings).not.toBeNull());
  expect(fetchMock).toHaveBeenCalledWith('/api/store/payment-settings?storeId=s-2', expect.anything());
  await act(() => result.current.save('GNEW'));
  const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH')!;
  expect(body(patch)).toEqual({ address: 'GNEW', storeId: 's-2' });
});

test('useStorePublish reads the store\'s status as the owner and publishes that store', async () => {
  const { result } = renderHook(() => useStorePublish('GOWNER', undefined, 's-2'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/published?storeId=s-2', expect.anything());
  await act(async () => { await result.current.publish(); });
  expect(body(fetchMock.mock.calls.at(-1)!)).toEqual({ publicKey: 'GOWNER', storeId: 's-2' });
});

test('the dashboard counts name the store', async () => {
  const contact = renderHook(() => useContactSubmissionCount('GOWNER', 's-2'));
  const newsletter = renderHook(() => useNewsletterSubscriberCount('GOWNER', 's-2'));
  await waitFor(() => expect(contact.result.current.count).toBe(3));
  await waitFor(() => expect(newsletter.result.current.count).toBe(3));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/contact?publicKey=GOWNER&storeId=s-2', expect.anything());
  expect(fetchMock).toHaveBeenCalledWith('/api/store/newsletter?publicKey=GOWNER&storeId=s-2', expect.anything());
});
