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
