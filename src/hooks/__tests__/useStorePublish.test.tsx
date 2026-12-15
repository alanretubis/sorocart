import { act, renderHook, waitFor } from '@testing-library/react';
import { useStorePublish } from '@/hooks/useStorePublish';

test('changing wallets while waiting to flush cancels the old publish', async () => {
  const net = jest.fn<Promise<Response>, [string, RequestInit?]>(async () => ({ ok: true, json: async () => ({ publishedAt: null }) } as Response)); global.fetch = net as unknown as typeof fetch;
  let finish!: (value: boolean) => void;
  const flush = () => new Promise<boolean>((resolve) => { finish = resolve; });
  const { result, rerender } = renderHook(({ key }) => useStorePublish(key, flush), { initialProps: { key: 'A' } });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  let published!: Promise<boolean>;
  act(() => { published = result.current.publish(); });
  rerender({ key: 'B' });
  await act(async () => finish(true));
  await expect(published).resolves.toBe(false);
  expect(net.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  expect(result.current.isPublishing).toBe(false);
});

test('a 409 wallet_required asks for the wallet step instead of showing an error; a later success clears it', async () => {
  const replies = [
    { ok: true, status: 200, json: async () => ({ publishedAt: null }) },
    { ok: false, status: 409, json: async () => ({ error: 'Connect a wallet to publish.', code: 'wallet_required' }) },
    { ok: true, status: 200, json: async () => ({ publishedAt: '2026-12-15T00:00:00.000Z' }) },
  ];
  global.fetch = jest.fn(async () => replies.shift() as unknown as Response) as unknown as typeof fetch;
  const { result } = renderHook(() => useStorePublish('acct-1', undefined, 'store-1'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  await act(async () => { expect(await result.current.publish()).toBe(false); });
  expect(result.current.walletRequired).toBe(true);
  expect(result.current.error).toBeNull();
  await act(async () => { expect(await result.current.publish()).toBe(true); });
  expect(result.current.walletRequired).toBe(false);
  expect(result.current.publishedAt).toBe('2026-12-15T00:00:00.000Z');
});

test("a new owner's first publish survives its own save creating the store, and asks for the wallet", async () => {
  const net = jest.fn<Promise<Response>, [string, RequestInit?]>(async () => ({
    ok: false, status: 409, json: async () => ({ error: 'Connect a wallet to publish.', code: 'wallet_required' }),
  } as unknown as Response));
  global.fetch = net as unknown as typeof fetch;
  let finish!: (value: boolean) => void;
  const flush = () => new Promise<boolean>((resolve) => { finish = resolve; });
  type P = { storeId: string | null; created: string | null };
  const { result, rerender } = renderHook(({ storeId, created }: P) => useStorePublish('acct-1', flush, storeId, created),
    { initialProps: { storeId: null, created: null } as P });
  let published!: Promise<boolean>;
  act(() => { published = result.current.publish(); });
  // The flushed save creates the store; the page then puts it in the URL, before the save's result is used.
  rerender({ storeId: null, created: 's-new' });
  rerender({ storeId: 's-new', created: 's-new' });
  expect(result.current.isPublishing).toBe(true);
  await act(async () => finish(true));
  await expect(published).resolves.toBe(false);
  const posts = net.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ publicKey: 'acct-1', storeId: 's-new' });
  expect(result.current.walletRequired).toBe(true);
  expect(result.current.isPublishing).toBe(false);
});

test('opening another store while the first one is being created cancels the publish', async () => {
  const net = jest.fn<Promise<Response>, [string, RequestInit?]>(async () => ({ ok: true, json: async () => ({ publishedAt: null }) } as Response));
  global.fetch = net as unknown as typeof fetch;
  let finish!: (value: boolean) => void;
  const flush = () => new Promise<boolean>((resolve) => { finish = resolve; });
  type P = { storeId: string | null; created: string | null };
  const { result, rerender } = renderHook(({ storeId, created }: P) => useStorePublish('acct-1', flush, storeId, created),
    { initialProps: { storeId: null, created: null } as P });
  let published!: Promise<boolean>;
  act(() => { published = result.current.publish(); });
  rerender({ storeId: 's-other', created: 's-new' });
  await act(async () => finish(true));
  await expect(published).resolves.toBe(false);
  expect(net.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
});

test('an owner with no store yet is not published, and the account id is never sent as a store key', async () => {
  const net = jest.fn(); global.fetch = net;
  const { result } = renderHook(() => useStorePublish('acct-1'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current).toMatchObject({ publishedAt: null, statusError: false });
  expect(net).not.toHaveBeenCalled();
});

test('signing in to another account while the save is running cancels the publish, for either account', async () => {
  const net = jest.fn<Promise<Response>, [string, RequestInit?]>(async () => ({ ok: true, json: async () => ({ publishedAt: null }) } as Response));
  global.fetch = net as unknown as typeof fetch;
  let finish!: (value: boolean) => void;
  const flush = () => new Promise<boolean>((resolve) => { finish = resolve; });
  const { result, rerender } = renderHook(({ key, storeId }: { key: string; storeId: string | null }) => useStorePublish(key, flush, storeId),
    { initialProps: { key: 'acct-A', storeId: null } as { key: string; storeId: string | null } });
  let published!: Promise<boolean>;
  act(() => { published = result.current.publish(); });
  rerender({ key: 'acct-B', storeId: 's-b' });
  // Even a save that reports success must not go on to publish the other account's store.
  await act(async () => finish(true));
  await expect(published).resolves.toBe(false);
  expect(net.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  expect(result.current).toMatchObject({ isPublishing: false, error: null, walletRequired: false });
});
