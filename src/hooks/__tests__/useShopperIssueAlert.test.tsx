import { renderHook, waitFor } from '@testing-library/react';
import { useShopperIssueAlert } from '@/hooks/useShopperIssueAlert';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

test('signed out: false and no request', () => {
  const { result } = renderHook(() => useShopperIssueAlert('GABC', false));
  expect(result.current).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('true when the store has something waiting', async () => {
  fetchMock.mockImplementation(() => json(200, { alert: true }));
  const { result } = renderHook(() => useShopperIssueAlert('GABC', true));
  await waitFor(() => expect(result.current).toBe(true));
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/issues?store=GABC');
});

test('false when nothing is waiting', async () => {
  fetchMock.mockImplementation(() => json(200, { alert: false }));
  const { result } = renderHook(() => useShopperIssueAlert('GABC', true));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(result.current).toBe(false);
});

test('an error or a failed request gives false', async () => {
  fetchMock.mockImplementation(() => json(500, { error: 'boom' }));
  const first = renderHook(() => useShopperIssueAlert('GABC', true));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(first.result.current).toBe(false);
  fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
  const second = renderHook(() => useShopperIssueAlert('GABC', true));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(second.result.current).toBe(false);
});
