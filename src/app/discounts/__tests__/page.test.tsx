import { render, screen } from '@testing-library/react';
import DiscountsPage from '@/app/discounts/page';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
const mockRefresh = jest.fn();
let mockLoadFailed = false;
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, loadFailed: mockLoadFailed, select: jest.fn(), refresh: mockRefresh }),
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

let mockPublicKey: string | null = 'GDISCOUNTSPAGE' + 'A'.repeat(42);
jest.mock('@/store/authStore', () => {
  // A wallet account whose id is its address, so the hooks' account key reads as the wallet.
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null, account: mockPublicKey === null ? null : { id: mockPublicKey, email: null, wallet: mockPublicKey, method: 'WALLET', google: false } });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useWalletLink: () => ({ link: jest.fn(), wallets: ['Varial'], isLinking: false, error: null, clearError: jest.fn() }),
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
jest.mock('@/hooks/useProducts', () => ({ useProducts: () => ({ products: [], isLoading: false }) }));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
jest.mock('@/components/builder/DiscountsPanel', () => ({ DiscountsPanel: () => <div>discounts panel</div> }));

beforeEach(() => {
  mockPublicKey = 'GDISCOUNTSPAGE' + 'A'.repeat(42);
  mockHydrated = true;
  mockLoadFailed = false;
});

test('a connected owner sees the Discounts heading, the panel and a way back', () => {
  render(<DiscountsPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Discounts' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to builder' })).toHaveAttribute('href', '/');
  expect(screen.getByText('discounts panel')).toBeInTheDocument();
});

test('signed out it asks to sign in and shows no panel', () => {
  mockPublicKey = null;
  render(<DiscountsPage />);
  expect(screen.getByText('Sign in to manage your discount codes.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to the builder' })).toHaveAttribute('href', '/');
  expect(screen.queryByText('discounts panel')).not.toBeInTheDocument();
});

test('before the stored session is read nothing is shown', () => {
  mockHydrated = false;
  render(<DiscountsPage />);
  expect(screen.queryByText('Sign in to manage your discount codes.')).not.toBeInTheDocument();
  expect(screen.queryByText('discounts panel')).not.toBeInTheDocument();
});

test('when the stores cannot be loaded it says so and shows no panel', () => {
  mockLoadFailed = true;
  render(<DiscountsPage />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your stores.");
  expect(screen.queryByText('discounts panel')).not.toBeInTheDocument();
});
