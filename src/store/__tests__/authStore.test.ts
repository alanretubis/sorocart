import { useAuthStore, type OwnerAccount } from '@/store/authStore';

const account: OwnerAccount = { id: 'acct-1', email: 'owner@example.com', wallet: null, method: 'EMAIL', google: false };

beforeEach(() => useAuthStore.getState().disconnect());

test('an account without a wallet is signed in with no address', () => {
  useAuthStore.getState().setAccount(account);
  expect(useAuthStore.getState()).toMatchObject({ account, isConnected: true, publicKey: null });
});

test('linking a wallet sets the address and keeps the account', () => {
  useAuthStore.getState().setAccount(account);
  useAuthStore.getState().setWallet('GWALLET');
  expect(useAuthStore.getState()).toMatchObject({ account: { ...account, wallet: 'GWALLET' }, isConnected: true, publicKey: 'GWALLET' });
});

test('a wallet account derives publicKey; signing out clears everything', () => {
  useAuthStore.getState().setAccount({ ...account, wallet: 'GOWNER', method: 'WALLET' });
  expect(useAuthStore.getState().publicKey).toBe('GOWNER');
  useAuthStore.getState().disconnect();
  expect(useAuthStore.getState()).toMatchObject({ account: null, isConnected: false, publicKey: null });
});

test('setWallet without an account does nothing', () => {
  useAuthStore.getState().setWallet('GWALLET');
  expect(useAuthStore.getState()).toMatchObject({ account: null, isConnected: false, publicKey: null });
});

test('stored state from before accounts (publicKey only) or a malformed account restores as signed out', () => {
  const merge = useAuthStore.persist.getOptions().merge!;
  const current = useAuthStore.getState();
  expect(merge({ publicKey: 'GOLD', isConnected: true }, current)).toMatchObject({ account: null, isConnected: false, publicKey: null });
  expect(merge({ account: { id: 3 } }, current)).toMatchObject({ account: null, isConnected: false });
  expect(merge({ account }, current)).toMatchObject({ account, isConnected: true, publicKey: null });
});
