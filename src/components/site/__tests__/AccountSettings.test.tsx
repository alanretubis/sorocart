import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountSettings } from '@/components/site/AccountSettings';
import type { OwnerAccount } from '@/store/authStore';

// These ask the server; their own tests cover them.
jest.mock('@/components/site/CashOut', () => ({ CashOut: () => null }));
jest.mock('@/components/site/ManagedWallet', () => ({ ManagedWallet: () => null }));
jest.mock('@/components/site/ManagedWalletButton', () => ({ ManagedWalletButton: () => null }));

const mockLink = jest.fn();
let mockLinkState: { wallets: string[]; isLinking: boolean; error: string | null } = { wallets: ['Varial'], isLinking: false, error: null };
jest.mock('@/hooks/useStellarWallet', () => ({ useWalletLink: () => ({ link: mockLink, clearError: jest.fn(), ...mockLinkState }) }));

const WALLET = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVW';
const walletOnly: OwnerAccount = { id: 'a1', email: null, wallet: WALLET, method: 'WALLET', google: false };
const full: OwnerAccount = { id: 'a2', email: 'owner@example.com', wallet: WALLET, method: 'EMAIL', google: true };
const emailOnly: OwnerAccount = { id: 'a3', email: 'owner@example.com', wallet: null, method: 'EMAIL', google: false };
const row = (name: string) => screen.getByRole('group', { name });

beforeEach(() => {
  mockLink.mockReset();
  mockLinkState = { wallets: ['Varial'], isLinking: false, error: null };
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })) as unknown as typeof fetch;
});

test('a wallet-only account is offered Add email and Connect Google', () => {
  render(<AccountSettings account={walletOnly} onChanged={jest.fn()} />);
  expect(within(row('Email')).getByRole('button', { name: 'Add email' })).toBeInTheDocument();
  expect(within(row('Google')).getByRole('link', { name: 'Connect Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=link&account=a1');
  expect(within(row('Wallet')).getByText(WALLET)).toBeInTheDocument();
  expect(within(row('Wallet')).queryByRole('button', { name: 'Connect wallet' })).not.toBeInTheDocument();
});

test('a complete account shows each identity and offers nothing to add', () => {
  render(<AccountSettings account={full} onChanged={jest.fn()} />);
  expect(within(row('Email')).getByText('owner@example.com')).toBeInTheDocument();
  expect(within(row('Google')).getByText('Connected')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add email' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Connect Google' })).not.toBeInTheDocument();
});

test('Add email links an email by code through the account routes, then reports the change', async () => {
  const onChanged = jest.fn();
  render(<AccountSettings account={walletOnly} onChanged={onChanged} />);
  await userEvent.click(screen.getByRole('button', { name: 'Add email' }));
  await userEvent.type(screen.getByLabelText('Email address'), 'new@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText('Enter the 8-digit code we emailed to new@example.com'), '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Add email' }));
  const urls = (global.fetch as jest.Mock).mock.calls.map(([url]) => url);
  expect(urls).toEqual(['/api/account/email/start', '/api/account/email/verify']);
  for (const [, init] of (global.fetch as jest.Mock).mock.calls) expect(new Headers(init.headers).get('X-SoroCart-Account')).toBe('a1');
  expect(onChanged).toHaveBeenCalled();
});

test('Connect wallet links a wallet; a conflict shows its copy', async () => {
  mockLinkState.error = 'This wallet is linked to another SoroCart account. Sign in with it instead.';
  render(<AccountSettings account={emailOnly} onChanged={jest.fn()} />);
  expect(within(row('Wallet')).getByRole('alert')).toHaveTextContent('This wallet is linked to another SoroCart account. Sign in with it instead.');
  await userEvent.click(within(row('Wallet')).getByRole('button', { name: 'Connect wallet' }));
  expect(mockLink).toHaveBeenCalledWith('Varial');
});

test('with several wallets each has its own button', async () => {
  mockLinkState.wallets = ['Varial', 'xBull'];
  render(<AccountSettings account={emailOnly} onChanged={jest.fn()} />);
  await userEvent.click(within(row('Wallet')).getByRole('button', { name: 'Connect with xBull' }));
  expect(mockLink).toHaveBeenCalledWith('xBull');
});

test('without email sign-in, an account with no email is not offered one; an email it has still shows', () => {
  process.env.NEXT_PUBLIC_EMAIL_SIGN_IN = 'off';
  try {
    const { rerender } = render(<AccountSettings account={walletOnly} onChanged={jest.fn()} />);
    expect(screen.queryByRole('group', { name: 'Email' })).not.toBeInTheDocument();
    rerender(<AccountSettings account={full} onChanged={jest.fn()} />);
    expect(within(row('Email')).getByText('owner@example.com')).toBeInTheDocument();
  } finally { delete process.env.NEXT_PUBLIC_EMAIL_SIGN_IN; }
});
