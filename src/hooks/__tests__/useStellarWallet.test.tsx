import { act, renderHook, waitFor } from '@testing-library/react';
import { isConnected, requestAccess, signMessage } from '@stellar/freighter-api';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import { useAuthStore } from '@/store/authStore';

jest.mock('@stellar/freighter-api', () => ({ isConnected: jest.fn(), requestAccess: jest.fn(), signMessage: jest.fn() }));
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
let net: jest.Mock;
beforeEach(() => {
  jest.resetAllMocks(); useAuthStore.getState().disconnect();
  net = jest.fn(async () => json({ publicKey: null })); global.fetch = net;
});

test('a remembered address is reconciled against the server before sessionReady', async () => {
  useAuthStore.getState().setPublicKey('FORGED');
  const { result } = renderHook(() => useStellarWallet());
  expect(result.current.sessionReady).toBe(false);
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  expect(useAuthStore.getState().publicKey).toBeNull();
});

test('connection requires a successful message proof before setting the wallet address', async () => {
  const { result } = renderHook(() => useStellarWallet());
  await waitFor(() => expect(result.current.sessionReady).toBe(true));
  jest.mocked(isConnected).mockResolvedValue({ isConnected: true });
  jest.mocked(requestAccess).mockResolvedValue({ address: 'OWNER' });
  jest.mocked(signMessage).mockResolvedValue({ signedMessage: 'A'.repeat(86) + '==', signerAddress: 'OWNER' });
  net.mockImplementation(async (url: string) => json(url.endsWith('challenge') ? { id: 'challenge', message: 'Sign in here' } : { publicKey: 'OWNER' }));
  await act(async () => { expect(await result.current.connectFreighter()).toBe('OWNER'); });
  expect(signMessage).toHaveBeenCalledWith('Sign in here', { address: 'OWNER', networkPassphrase: 'Test SDF Network ; September 2015' });
  expect(useAuthStore.getState().publicKey).toBe('OWNER');
});

test('no wallet extension says Varial is not found', async () => {
  jest.mocked(isConnected).mockResolvedValue({ isConnected: false });
  const { result } = renderHook(() => useStellarWallet());
  await act(async () => { expect(await result.current.connectFreighter()).toBeNull(); });
  expect(result.current.error).toBe(WALLET_NOT_FOUND);
  expect(WALLET_NOT_FOUND).toBe('Varial wallet not found. Please install the extension.');
});

test('signing rejection leaves no authenticated address and can be retried', async () => {
  const { result } = renderHook(() => useStellarWallet()); await waitFor(() => expect(result.current.sessionReady).toBe(true));
  jest.mocked(isConnected).mockResolvedValue({ isConnected: true });
  jest.mocked(requestAccess).mockResolvedValue({ address: 'OWNER' });
  jest.mocked(signMessage).mockResolvedValue({ signedMessage: null, signerAddress: '', error: { code: -4, message: 'User declined' } });
  net.mockResolvedValue(json({ id: 'challenge', message: 'Sign in' }));
  await act(async () => { expect(await result.current.connectFreighter()).toBeNull(); });
  expect(result.current.error).toBe('User declined'); expect(result.current.isLoading).toBe(false);
  expect(useAuthStore.getState().publicKey).toBeNull();
});

test('expiry preserves the displayed draft identity and offers verification; logout waits for server revocation', async () => {
  net.mockResolvedValue(json({ publicKey: 'OWNER' }));
  const { result } = renderHook(() => useStellarWallet()); await waitFor(() => expect(result.current.sessionReady).toBe(true));
  act(() => window.dispatchEvent(new Event('sorocart-session-expired')));
  expect(result.current.needsVerification).toBe(true); expect(useAuthStore.getState().publicKey).toBe('OWNER');
  net.mockResolvedValue(json({ error: 'Unavailable' }, false));
  await act(async () => result.current.handleDisconnect());
  expect(useAuthStore.getState().publicKey).toBe('OWNER'); expect(result.current.error).toContain('Could not disconnect');
  net.mockResolvedValue(json({ success: true }));
  await act(async () => result.current.handleDisconnect());
  expect(useAuthStore.getState().publicKey).toBeNull();
});
