import { renderHook, act, waitFor } from '@testing-library/react';
import { useShopper } from '@/hooks/useShopper';
import { goTo } from '@/lib/navigate';

jest.mock('@/lib/navigate', () => ({ goTo: jest.fn() }));

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
  (goTo as jest.Mock).mockReset();
  window.history.replaceState(null, '', '/store/GABC');
});

test('reads the session on mount: signed in with an account', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: { name: 'Ann', email: 'a@b.co' } }));
  const { result } = renderHook(() => useShopper('GABC'));
  expect(result.current.status).toBe('loading');
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  expect(result.current.account).toEqual({ name: 'Ann', email: 'a@b.co' });
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/session?store=GABC');
});

test('no account means signed out, and a failed read also means signed out', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const first = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(first.result.current.status).toBe('signedOut'));
  fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  const second = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(second.result.current.status).toBe('signedOut'));
});

test('signIn posts the store and the current path, then goes to Google', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  window.history.replaceState(null, '', '/store/GABC/about');
  fetchMock.mockImplementationOnce(() => json(200, { authorizeUrl: 'https://accounts.google.com/x' }));
  await act(() => result.current.signIn());
  expect(fetchMock).toHaveBeenLastCalledWith('/api/shopper/auth/google/start', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ store: 'GABC', returnPath: '/store/GABC/about' }),
  }));
  expect(goTo).toHaveBeenCalledWith('https://accounts.google.com/x');
});

test('signIn shows the server message when sign-in is unavailable and does not navigate', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  fetchMock.mockImplementationOnce(() => json(503, { error: "Shopper sign-in isn't set up for this site." }));
  await act(() => result.current.signIn());
  expect(result.current.error).toBe("Shopper sign-in isn't set up for this site.");
  expect(goTo).not.toHaveBeenCalled();
});

test('signOut posts and returns to signed out', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: { name: 'Ann', email: 'a@b.co' } }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  fetchMock.mockImplementationOnce(() => json(200, { success: true }));
  await act(() => result.current.signOut());
  expect(fetchMock).toHaveBeenLastCalledWith('/api/shopper/logout', expect.objectContaining({ method: 'POST' }));
  expect(result.current.status).toBe('signedOut');
  expect(result.current.account).toBeNull();
});

test('a failed sign-out keeps the shopper signed in and says so', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: { name: 'Ann', email: 'a@b.co' } }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  fetchMock.mockImplementationOnce(() => json(500, { error: 'x' }));
  await act(() => result.current.signOut());
  expect(result.current.status).toBe('signedIn');
  expect(result.current.error).toBe("Couldn't sign you out. Please try again.");
});

test('?signin=failed sets the error and removes the parameter from the address', async () => {
  window.history.replaceState(null, '', '/store/GABC?signin=failed&keep=1');
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  expect(result.current.error).toBe("Google sign-in didn't work. Please try again.");
  expect(window.location.search).toBe('?keep=1');
});

test('isSigningIn is true while the sign-in request is out and stays true once Google is being opened', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  expect(result.current.isSigningIn).toBe(false);
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.signIn(); });
  expect(result.current.isSigningIn).toBe(true);
  await act(async () => { release({ ok: true, status: 200, json: () => Promise.resolve({ authorizeUrl: 'https://accounts.google.com/x' }) } as Response); await pending; });
  expect(goTo).toHaveBeenCalledWith('https://accounts.google.com/x');
  expect(result.current.isSigningIn).toBe(true); // the page is leaving; the button stays busy
});

test('isSigningIn goes back to false when sign-in cannot start, so the shopper can try again', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  fetchMock.mockImplementationOnce(() => json(503, { error: "Shopper sign-in isn't set up for this site." }));
  await act(() => result.current.signIn());
  expect(result.current.isSigningIn).toBe(false);
  fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  await act(() => result.current.signIn());
  expect(result.current.isSigningIn).toBe(false);
  expect(result.current.error).toBe("Google sign-in didn't work. Please try again.");
});

test('trying again clears the earlier error', async () => {
  window.history.replaceState(null, '', '/store/GABC?signin=failed');
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.error).not.toBeNull());
  fetchMock.mockImplementationOnce(() => json(200, { authorizeUrl: 'https://accounts.google.com/y' }));
  await act(() => result.current.signIn());
  expect(result.current.error).toBeNull();
});

test('isSigningOut is true while the sign-out request is out, and errors say which action failed', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: { name: 'Ann', email: 'a@b.co' } }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  expect(result.current.isSigningOut).toBe(false);
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.signOut(); });
  expect(result.current.isSigningOut).toBe(true);
  await act(async () => { release({ ok: false, status: 500, json: () => Promise.resolve({}) } as Response); await pending; });
  expect(result.current.isSigningOut).toBe(false);
  expect(result.current.error).toBe("Couldn't sign you out. Please try again.");
  expect(result.current.errorAction).toBe('signOut');
  fetchMock.mockImplementationOnce(() => json(200, { success: true }));
  await act(() => result.current.signOut());
  expect(result.current.error).toBeNull();
  expect(result.current.errorAction).toBeNull();
  expect(result.current.isSigningOut).toBe(false);
});

test('a failed sign-in reports errorAction signIn', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { account: null }));
  const { result } = renderHook(() => useShopper('GABC'));
  await waitFor(() => expect(result.current.status).toBe('signedOut'));
  fetchMock.mockImplementationOnce(() => json(503, { error: 'Not set up.' }));
  await act(() => result.current.signIn());
  expect(result.current.errorAction).toBe('signIn');
});
