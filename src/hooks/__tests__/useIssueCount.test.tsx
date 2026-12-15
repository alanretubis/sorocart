import { act, renderHook, waitFor } from '@testing-library/react';
import { useIssueCount } from '@/hooks/useIssueCount';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
let visibility: DocumentVisibilityState = 'visible';
beforeAll(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility }); });
beforeEach(() => { visibility = 'visible'; fetchMock = jest.fn(); global.fetch = fetchMock; });
afterEach(() => { jest.useRealTimers(); });

test('loads the counts for a signed-in owner', async () => {
  fetchMock.mockImplementation(() => json(200, { unread: 2, open: 5 }));
  const { result } = renderHook(() => useIssueCount('GOWNER'));
  await waitFor(() => expect(result.current).toEqual({ unread: 2, open: 5 }));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/issues', expect.anything());
});

test('no key: zeros and no request', () => {
  const { result } = renderHook(() => useIssueCount(null));
  expect(result.current).toEqual({ unread: 0, open: 0 });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('an error or a malformed answer gives zeros', async () => {
  fetchMock.mockImplementation(() => json(500, { error: 'boom' }));
  const { result } = renderHook(() => useIssueCount('GOWNER'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(result.current).toEqual({ unread: 0, open: 0 });
});

test('a 401 raises the session-expired event', async () => {
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  fetchMock.mockImplementation(() => json(401, { error: 'Sign in again.' }));
  renderHook(() => useIssueCount('GOWNER'));
  await waitFor(() => expect(expired).toHaveBeenCalled());
  window.removeEventListener('sorocart-session-expired', expired);
});

test('polls every 30 s while visible, and clears when the wallet goes', async () => {
  jest.useFakeTimers();
  fetchMock.mockImplementationOnce(() => json(200, { unread: 1, open: 1 })).mockImplementation(() => json(200, { unread: 3, open: 3 }));
  let key: string | null = 'GOWNER';
  const { result, rerender } = renderHook(() => useIssueCount(key));
  await waitFor(() => expect(result.current.unread).toBe(1));
  await act(async () => { jest.advanceTimersByTime(30_000); });
  await waitFor(() => expect(result.current.unread).toBe(3));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  key = null;
  rerender();
  expect(result.current).toEqual({ unread: 0, open: 0 });
  await act(async () => { jest.advanceTimersByTime(60_000); });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('polling stops, on the timer and on focus, once the session is another account\'s', async () => {
  jest.useFakeTimers();
  fetchMock.mockImplementationOnce(() => json(200, { unread: 1, open: 1 })).mockImplementation(() => json(409, { error: 'x', code: 'account_changed' }));
  const { result } = renderHook(() => useIssueCount('acct-A'));
  await waitFor(() => expect(result.current.unread).toBe(1));
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await act(async () => { jest.advanceTimersByTime(120_000); window.dispatchEvent(new Event('focus')); });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(result.current.unread).toBe(1);
});
