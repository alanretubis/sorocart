import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignInChoices } from '@/components/site/SignInChoices';
import type { WalletState } from '@/components/site/WalletButton';

const wallet = (over: Partial<WalletState> = {}): WalletState => ({
  isConnected: false, publicKey: null, isLoading: false, error: null, onConnect: jest.fn(), onDisconnect: jest.fn(), ...over,
});

beforeEach(() => { global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })) as unknown as typeof fetch; });

test('offers Google, an emailed code and a wallet', () => {
  render(<SignInChoices wallet={wallet()} onSignedIn={jest.fn()} />);
  expect(screen.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=sign-in');
  expect(screen.getByRole('button', { name: 'Email me a code' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Connect a wallet' })).toBeInTheDocument();
});

test('Connect a wallet starts the wallet sign-in', async () => {
  const onConnect = jest.fn();
  render(<SignInChoices wallet={wallet({ onConnect })} onSignedIn={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Connect a wallet' }));
  expect(onConnect).toHaveBeenCalledTimes(1);
});

test('with several wallets, Connect a wallet opens the chooser', async () => {
  const select = jest.fn();
  render(<SignInChoices wallet={wallet({ choices: [{ name: 'Varial', select: jest.fn() }, { name: 'Hana', select }] })} onSignedIn={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Connect a wallet' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Connect with Hana' }));
  expect(select).toHaveBeenCalled();
});

test('a wallet error is an alert', () => {
  render(<SignInChoices wallet={wallet({ error: 'User declined' })} onSignedIn={jest.fn()} />);
  expect(screen.getByRole('alert')).toHaveTextContent('User declined');
});

test('while a wallet connects the button is busy', () => {
  render(<SignInChoices wallet={wallet({ isLoading: true })} onSignedIn={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Connecting...' })).toBeDisabled();
});

test('a verified code signs in', async () => {
  const onSignedIn = jest.fn();
  render(<SignInChoices wallet={wallet()} onSignedIn={onSignedIn} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText('Enter the 8-digit code we emailed to owner@example.com'), '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(onSignedIn).toHaveBeenCalled();
});

test('without email sign-in, only Google and a wallet are offered', () => {
  process.env.NEXT_PUBLIC_EMAIL_SIGN_IN = 'off';
  try {
    render(<SignInChoices wallet={wallet()} onSignedIn={jest.fn()} />);
    expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect a wallet' })).toBeInTheDocument();
  } finally { delete process.env.NEXT_PUBLIC_EMAIL_SIGN_IN; }
});
