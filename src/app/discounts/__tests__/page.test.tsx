import { render, screen } from '@testing-library/react';
import DiscountsPage from '@/app/discounts/page';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, select: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

let mockPublicKey: string | null = 'GDISCOUNTSPAGE' + 'A'.repeat(42);
jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
jest.mock('@/hooks/useProducts', () => ({ useProducts: () => ({ products: [], isLoading: false }) }));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
jest.mock('@/components/builder/DiscountsPanel', () => ({ DiscountsPanel: () => <div>discounts panel</div> }));

beforeEach(() => {
  mockPublicKey = 'GDISCOUNTSPAGE' + 'A'.repeat(42);
  mockHydrated = true;
});

test('a connected owner sees the Discounts heading, the panel and a way back', () => {
  render(<DiscountsPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Discounts' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to builder' })).toHaveAttribute('href', '/');
  expect(screen.getByText('discounts panel')).toBeInTheDocument();
});

test('without a wallet it asks to connect and shows no panel', () => {
  mockPublicKey = null;
  render(<DiscountsPage />);
  expect(screen.getByText('Connect your wallet to manage your discount codes.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to the builder' })).toHaveAttribute('href', '/');
  expect(screen.queryByText('discounts panel')).not.toBeInTheDocument();
});

test('before the stored session is read nothing is shown', () => {
  mockHydrated = false;
  render(<DiscountsPage />);
  expect(screen.queryByText('Connect your wallet to manage your discount codes.')).not.toBeInTheDocument();
  expect(screen.queryByText('discounts panel')).not.toBeInTheDocument();
});
