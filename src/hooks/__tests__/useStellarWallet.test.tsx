import { act, renderHook, waitFor } from '@testing-library/react';
import { isConnected, requestAccess, signMessage } from '@stellar/freighter-api';
import { EXPIRED_ACCOUNT, EXPIRED_WALLET, useStellarWallet, useWalletLink } from '@/hooks/useStellarWallet';
import { WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import { useAuthStore, type OwnerAccount } from '@/store/authStore';

jest.mock('@stellar/freighter-api', () => ({ isConnected: jest.fn(), requestAccess: jest.fn(), signMessage: jest.fn() }));
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
const walletAccount = (wallet = 'OWNER'): OwnerAccount => ({ id: 'acct-1', email: null, wallet, method: 'WALLET', google: false });
const emailAccount: OwnerAccount = { id: 'acct-2', email: 'owner@example.com', wallet: null, method: 'EMAIL', google: false };
const session = (account: OwnerAccount | null) => json({ account, publicKey: account?.wallet ?? null, expiresAt: null });
let net: jest.Mock;
beforeEach(() => {
  jest.resetAllMocks(); useAuthStore.getState().disconnect();
  net = jest.fn(async () => session(null)); global.fetch = net;
});

const freighterSigns = (address = 'OWNER') => {
  jest.mocked(isConnected).mockResolvedValue({ isConnected: true });
  jest.mocked(requestAccess).mockResolvedValue({ address });
  jest.mocked(signMessage).mockResolvedValue({ signedMessage: 'A'.repeat(86) + '==', signerAddress: address });
};

test('a remembered account is reconciled against the server before sessionReady', async () => {
  useAuthStore.getState().setAccount(walletAccount('FORGED'));
  const { result } = renderHook(() => useStellarWallet());
  expect(result.current.sessionReady).toBe(false);
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  expect(useAuthStore.getState().account).toBeNull();
});

test('an email session with no wallet is signed in with a null address', async () => {
  net.mockResolvedValue(session(emailAccount));
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  expect(useAuthStore.getState()).toMatchObject({ account: emailAccount, isConnected: true, publicKey: null });
});

test('connection requires a successful message proof, then reads the account', async () => {
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  freighterSigns();
  net.mockImplementation(async (url: string) => url.endsWith('challenge') ? json({ id: 'challenge', message: 'Sign in here' })
    : url.endsWith('verify') ? json({ publicKey: 'OWNER' }) : session(walletAccount()));
  await act(async () => { expect(await result.current.connectFreighter()).toBe('OWNER'); });
  expect(signMessage).toHaveBeenCalledWith('Sign in here', { address: 'OWNER', networkPassphrase: 'Test SDF Network ; September 2015' });
  expect(net).toHaveBeenCalledWith('/api/auth/challenge', expect.anything());
  expect(useAuthStore.getState().account).toEqual(walletAccount());
  expect(useAuthStore.getState().publicKey).toBe('OWNER');
});

test('refreshSession picks up an account signed in elsewhere (emailed code)', async () => {
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  net.mockResolvedValue(session(emailAccount));
  await act(async () => { expect(await result.current.refreshSession()).toEqual(emailAccount); });
  expect(useAuthStore.getState().isConnected).toBe(true);
});

test('no wallet extension says Varial is not found', async () => {
  jest.mocked(isConnected).mockResolvedValue({ isConnected: false });
  const { result } = renderHook(() => useStellarWallet());
  await act(async () => { expect(await result.current.connectFreighter()).toBeNull(); });
  expect(result.current.error).toBe(WALLET_NOT_FOUND);
  expect(WALLET_NOT_FOUND).toBe('Varial wallet not found. Please install the extension.');
});

test('signing rejection leaves no authenticated account and can be retried', async () => {
  const { result } = renderHook(() => useStellarWallet()); await waitFor(() => expect(result.current.sessionReady).toBe(true));
  jest.mocked(isConnected).mockResolvedValue({ isConnected: true });
  jest.mocked(requestAccess).mockResolvedValue({ address: 'OWNER' });
  jest.mocked(signMessage).mockResolvedValue({ signedMessage: null, signerAddress: '', error: { code: -4, message: 'User declined' } });
  net.mockResolvedValue(json({ id: 'challenge', message: 'Sign in' }));
  await act(async () => { expect(await result.current.connectFreighter()).toBeNull(); });
  expect(result.current.error).toBe('User declined'); expect(result.current.isLoading).toBe(false);
  expect(useAuthStore.getState().account).toBeNull();
});

test('expiry keeps the account and offers verification; sign-out waits for server revocation', async () => {
  net.mockResolvedValue(session(walletAccount()));
  const { result } = renderHook(() => useStellarWallet()); await waitFor(() => expect(result.current.sessionReady).toBe(true));
  act(() => window.dispatchEvent(new Event('sorocart-session-expired')));
  expect(result.current.needsVerification).toBe(true); expect(useAuthStore.getState().publicKey).toBe('OWNER');
  expect(result.current.error).toBe(EXPIRED_WALLET);
  net.mockResolvedValue(json({ error: 'Unavailable' }, false));
  await act(async () => result.current.handleDisconnect());
  expect(useAuthStore.getState().publicKey).toBe('OWNER'); expect(result.current.error).toContain('Could not sign out');
  net.mockResolvedValue(json({ success: true }));
  await act(async () => result.current.handleDisconnect());
  expect(useAuthStore.getState().account).toBeNull();
});

test('expiry without a wallet asks the owner to sign in again', async () => {
  net.mockResolvedValue(session(emailAccount));
  const { result } = renderHook(() => useStellarWallet()); await waitFor(() => expect(result.current.sessionReady).toBe(true));
  act(() => window.dispatchEvent(new Event('sorocart-session-expired')));
  expect(result.current.error).toBe(EXPIRED_ACCOUNT);
});

test('link mode links the wallet to the signed-in account and keeps the session', async () => {
  useAuthStore.getState().setAccount(emailAccount);
  freighterSigns('GLINKED');
  net.mockImplementation(async (url: string) => url.endsWith('challenge') ? json({ id: 'link-1', message: 'Link here' }) : json({ wallet: 'GLINKED' }));
  const { result } = renderHook(() => useWalletLink('acct-2'));
  await act(async () => { expect(await result.current.link()).toBe('GLINKED'); });
  expect(net.mock.calls.map(([url]) => url)).toEqual(['/api/account/wallet/challenge', '/api/account/wallet/verify']);
  expect(useAuthStore.getState().account).toEqual({ ...emailAccount, wallet: 'GLINKED' });
  // Both requests name the account the wallet is for.
  for (const [, init] of net.mock.calls) expect(new Headers(init.headers).get('X-SoroCart-Account')).toBe('acct-2');
});

test('a wallet linked to the account the form was opened for is not shown on another one', async () => {
  freighterSigns('GLINKED');
  net.mockImplementation(async (url: string) => url.endsWith('challenge') ? json({ id: 'link-1', message: 'Link here' }) : json({ wallet: 'GLINKED' }));
  const { result } = renderHook(() => useWalletLink('acct-2'));
  useAuthStore.getState().setAccount({ ...emailAccount, id: 'acct-3' });
  await act(async () => { await result.current.link(); });
  expect(new Headers(net.mock.calls[0][1].headers).get('X-SoroCart-Account')).toBe('acct-2');
  expect(useAuthStore.getState().account).toEqual({ ...emailAccount, id: 'acct-3' });
});

test('link mode shows the conflict copy and changes nothing', async () => {
  useAuthStore.getState().setAccount(emailAccount);
  freighterSigns('GTAKEN');
  const conflict = 'This wallet is linked to another SoroCart account. Sign in with it instead.';
  net.mockImplementation(async (url: string) => url.endsWith('challenge') ? json({ id: 'link-1', message: 'Link here' }) : json({ error: conflict }, false));
  const { result } = renderHook(() => useWalletLink('acct-2'));
  await act(async () => { expect(await result.current.link()).toBeNull(); });
  expect(result.current.error).toBe(conflict);
  expect(result.current.isLinking).toBe(false);
  expect(useAuthStore.getState().account).toEqual(emailAccount);
});

test('an expired email session with a linked wallet asks to sign in again, not to verify the wallet', async () => {
  net.mockResolvedValue(session({ ...emailAccount, wallet: 'OWNER' }));
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  act(() => window.dispatchEvent(new Event('sorocart-session-expired')));
  expect(result.current.error).toBe(EXPIRED_ACCOUNT);
  expect(EXPIRED_ACCOUNT).toContain('Your edits are still on screen.');
  expect(EXPIRED_ACCOUNT).not.toMatch(/wallet|sign out/i);
});

test('a slow refreshSession that finishes after sign-out does not sign the owner back in', async () => {
  net.mockResolvedValue(session(emailAccount));
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  let answer!: (value: unknown) => void;
  net.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  let refreshed!: Promise<OwnerAccount | null>;
  act(() => { refreshed = result.current.refreshSession(); });
  net.mockResolvedValue(json({}));
  await act(async () => { await result.current.handleDisconnect(); });
  await act(async () => { answer(session(emailAccount)); expect(await refreshed).toBeNull(); });
  expect(useAuthStore.getState().account).toBeNull();
});
