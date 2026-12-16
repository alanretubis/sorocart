import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManagedWalletButton } from '@/components/site/ManagedWalletButton';
import { useAuthStore } from '@/store/authStore';

const account = { id: 'a1', email: 'owner@example.com', wallet: null, method: 'EMAIL' as const, google: false };
const originalFetch = global.fetch;
let offered: boolean;
let made: () => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
beforeEach(() => {
  offered = true;
  made = async () => ({ ok: true, json: async () => ({ wallet: 'GNEW' }) });
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? made() : { ok: true, json: async () => ({ offered }) })) as unknown as typeof fetch;
  act(() => useAuthStore.getState().setAccount(account));
});
afterEach(() => { global.fetch = originalFetch; });

test('makes a wallet and puts it on the account', async () => {
  const onCreated = jest.fn();
  render(<ManagedWalletButton accountId="a1" onCreated={onCreated} />);
  expect(await screen.findByText(/SoroCart's wallet provider keeps its key/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Create a wallet for me' }));
  expect(onCreated).toHaveBeenCalledWith('GNEW');
  expect(useAuthStore.getState().publicKey).toBe('GNEW');
  const [, init] = (global.fetch as jest.Mock).mock.calls.find(([, i]) => i?.method === 'POST');
  expect(new Headers(init.headers).get('X-SoroCart-Account')).toBe('a1');
});

test('shows nothing where managed wallets are not offered', async () => {
  offered = false;
  const { container } = render(<ManagedWalletButton accountId="a1" />);
  await act(async () => {});
  expect(container).toBeEmptyDOMElement();
});

test('says it can take a minute, and shows why it failed', async () => {
  let finish!: () => void;
  made = () => new Promise((resolve) => { finish = () => resolve({ ok: false, json: async () => ({ error: 'Your wallet is still being set up. Try again in a minute.' }) }); });
  render(<ManagedWalletButton accountId="a1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Create a wallet for me' }));
  expect(screen.getByRole('button', { name: 'Creating your wallet...' })).toBeDisabled();
  await act(async () => finish());
  expect(screen.getByRole('alert')).toHaveTextContent('still being set up');
  expect(screen.getByRole('button', { name: 'Create a wallet for me' })).toBeEnabled();
  expect(useAuthStore.getState().publicKey).toBeNull();
});
