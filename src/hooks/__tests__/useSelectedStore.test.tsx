import { act, renderHook, waitFor } from '@testing-library/react';
import { ownerHref, useSelectedStore } from '@/hooks/useSelectedStore';

let mockSearch = '';
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockSearch),
  usePathname: () => '/orders',
  useRouter: () => ({ replace: mockReplace }),
}));

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const A = { id: 's-a', handle: 'shop-a', name: 'Shop A' };
const B = { id: 's-b', handle: 'shop-b', name: '' };
let fetchMock: jest.Mock;
beforeEach(() => {
  mockSearch = '';
  mockReplace.mockReset();
  fetchMock = jest.fn(() => json(200, { stores: [A, B], limit: 2 }));
  global.fetch = fetchMock;
});

test('without ?store= it opens the first store once the list has loaded', async () => {
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  expect(result.current.ready).toBe(false);
  expect(result.current.storeId).toBeNull();
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(fetchMock).toHaveBeenCalledWith('/api/stores', expect.objectContaining({ cache: 'no-store' }));
  expect(result.current).toMatchObject({ storeId: 's-a', requestedId: null, stores: [A, B], limit: 2, notFound: false });
});

test('?store= picks that store', async () => {
  mockSearch = 'store=s-b&filter=issues';
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ storeId: 's-b', requestedId: 's-b', notFound: false });
});

test('an unknown ?store= is reported as not found and selects nothing', async () => {
  mockSearch = 'store=s-foreign';
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ storeId: null, notFound: true });
});

test('a failed list falls back to the URL store and never reports not found', async () => {
  mockSearch = 'store=s-x';
  fetchMock.mockImplementation(() => json(500, { error: 'boom' }));
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ storeId: 's-x', notFound: false, loadFailed: false, stores: [] });
});

test('a wallet with no store yet has no store selected and no error', async () => {
  fetchMock.mockImplementation(() => json(200, { stores: [], limit: 1 }));
  const { result } = renderHook(() => useSelectedStore('GNEW'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ storeId: null, notFound: false, loadFailed: false, limit: 1 });
});

test('select writes ?store= with router.replace, keeping the other parameters, and trusts the store before the list has it', async () => {
  mockSearch = 'filter=issues';
  const { result, rerender } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  act(() => result.current.select('s-new'));
  expect(mockReplace).toHaveBeenCalledWith('/orders?filter=issues&store=s-new', { scroll: false });
  mockSearch = 'filter=issues&store=s-new';
  rerender();
  expect(result.current).toMatchObject({ storeId: 's-new', notFound: false });
});

test('signed out loads nothing; a wallet change drops the previous stores', async () => {
  let key: string | null = null;
  const { result, rerender } = renderHook(() => useSelectedStore(key));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(result.current.ready).toBe(false);
  key = 'GOWNER';
  rerender();
  await waitFor(() => expect(result.current.stores).toHaveLength(2));
  fetchMock.mockImplementation(() => new Promise(() => undefined));
  key = 'GOTHER';
  rerender();
  expect(result.current.stores).toEqual([]);
  expect(result.current.ready).toBe(false);
});

test('refresh reloads the list', async () => {
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  fetchMock.mockImplementation(() => json(200, { stores: [A, B, { id: 's-c', handle: 'c', name: 'C' }], limit: 3 }));
  await act(() => result.current.refresh());
  expect(result.current.stores).toHaveLength(3);
  expect(result.current.limit).toBe(3);
});

test('ownerHref keeps the store on links between owner pages', () => {
  expect(ownerHref('/orders', null)).toBe('/orders');
  expect(ownerHref('/orders', 's 1')).toBe('/orders?store=s%201');
  expect(ownerHref('/orders?filter=issues', 's-1')).toBe('/orders?filter=issues&store=s-1');
  expect(ownerHref('/', 's-1')).toBe('/?store=s-1');
});

test('a failed list with no store in the URL is a load failure, not an owner without stores; refresh recovers', async () => {
  fetchMock.mockImplementation(() => json(500, { error: 'boom' }));
  const { result } = renderHook(() => useSelectedStore('GOWNER'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ storeId: null, loadFailed: true });
  fetchMock.mockImplementation(() => json(200, { stores: [A], limit: 1 }));
  await act(() => result.current.refresh());
  expect(result.current).toMatchObject({ storeId: 's-a', loadFailed: false });
});
