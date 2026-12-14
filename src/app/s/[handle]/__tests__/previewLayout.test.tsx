import { render, screen } from '@testing-library/react';
import PreviewLayout from '@/app/s/[handle]/preview/layout';
import { getOwner } from '@/lib/auth/session';
import { currentStore } from '@/lib/stores/storefrontPage';

jest.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'sorocart-session=x' }) }));
jest.mock('@/lib/auth/session', () => ({ appOrigin: () => 'http://localhost:3000', getOwner: jest.fn() }));
jest.mock('@/lib/stores/storefrontPage', () => ({ currentStore: jest.fn() }));

const OWNER_A = `G${'A'.repeat(55)}`;
const OWNER_B = `G${'B'.repeat(55)}`;
const show = async () => render(await PreviewLayout({ children: <p>Draft content</p>, params: Promise.resolve({ handle: 'cedar-goods' }) }));

// jsdom has no fetch Request; the layout only builds one to pass its cookie to getOwner.
beforeAll(() => {
  if (typeof globalThis.Request === 'undefined') {
    Object.defineProperty(globalThis, 'Request', { configurable: true, value: class { constructor(readonly url: string, readonly init?: unknown) {} } });
  }
});

beforeEach(() => jest.mocked(currentStore).mockResolvedValue({ handle: 'cedar-goods', ownerWallet: OWNER_A, ownerId: 'acct-a' }));
const signedIn = (userId: string, wallet: string | null, method: 'WALLET' | 'EMAIL' | 'GOOGLE' = 'WALLET') =>
  jest.mocked(getOwner).mockResolvedValue({ userId, wallet, email: null, method, expiresAt: new Date(Date.now() + 60_000) });

test('the signed-in owner of a different store gets the non-owner page, not the draft', async () => {
  signedIn('acct-b', OWNER_B);
  await show();
  expect(screen.getByRole('heading', { name: 'Verify your wallet to preview this store' })).toBeInTheDocument();
  expect(screen.queryByText('Draft content')).not.toBeInTheDocument();
});

test('no session gets the non-owner page', async () => {
  jest.mocked(getOwner).mockResolvedValue(null);
  await show();
  expect(screen.queryByText('Draft content')).not.toBeInTheDocument();
});

test('another account that has the same wallet label still gets the non-owner page', async () => {
  signedIn('acct-b', OWNER_A);
  await show();
  expect(screen.queryByText('Draft content')).not.toBeInTheDocument();
});

test('the owning account sees the draft even without a wallet', async () => {
  signedIn('acct-a', null, 'EMAIL');
  await show();
  expect(screen.getByText('Draft content')).toBeInTheDocument();
});

test('the owner sees the draft', async () => {
  signedIn('acct-a', OWNER_A);
  await show();
  expect(screen.getByText('Draft content')).toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Draft preview' })).toBeInTheDocument();
});
