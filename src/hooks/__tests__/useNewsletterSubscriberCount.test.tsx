import { renderHook, waitFor } from '@testing-library/react';
import { useNewsletterSubscriberCount } from '@/hooks/useNewsletterSubscriberCount';

const jsonResponse = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;

afterEach(() => {
  jest.restoreAllMocks();
});

test('fetches the count, clears it when the key changes, handles a failed request as 0 without throwing', async () => {
  const fetchMock = jest.fn(async (url: string) => {
    if (url.includes('K1')) return jsonResponse({ count: 3 });
    throw new Error('network down');
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => {});

  const { result, rerender } = renderHook(({ key }: { key: string | null }) => useNewsletterSubscriberCount(key), {
    initialProps: { key: 'K1' as string | null },
  });
  expect(result.current.isLoading).toBe(true);
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.count).toBe(3);
  expect(fetchMock).toHaveBeenCalledWith('/api/store/newsletter?publicKey=K1', expect.anything());

  // Another wallet whose request fails: the old count is cleared and the hook settles on 0.
  rerender({ key: 'K2' });
  expect(result.current.count).toBe(0);
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.count).toBe(0);

  // No wallet: no request, 0, not loading.
  fetchMock.mockClear();
  rerender({ key: null });
  expect(result.current.count).toBe(0);
  expect(result.current.isLoading).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('a server error answer counts as 0', async () => {
  global.fetch = jest.fn(async () => jsonResponse({ error: 'Internal Server Error' }, false)) as unknown as typeof fetch;
  const { result } = renderHook(() => useNewsletterSubscriberCount('K1'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.count).toBe(0);
});

test("a stale answer for the previous key is ignored", async () => {
  let resolveFirst: (r: Response) => void = () => {};
  global.fetch = jest.fn((url: string) => {
    if (url.includes('OLD')) return new Promise<Response>((resolve) => (resolveFirst = resolve));
    return Promise.resolve(jsonResponse({ count: 1 }));
  }) as unknown as typeof fetch;

  const { result, rerender } = renderHook(({ key }: { key: string }) => useNewsletterSubscriberCount(key), {
    initialProps: { key: 'OLD' },
  });
  rerender({ key: 'NEW' });
  await waitFor(() => expect(result.current.count).toBe(1));
  resolveFirst(jsonResponse({ count: 99 }));
  // Give the stale promise a chance to settle; it must not overwrite the current count.
  await new Promise((r) => setTimeout(r, 0));
  expect(result.current.count).toBe(1);
  expect(result.current.isLoading).toBe(false);
});
