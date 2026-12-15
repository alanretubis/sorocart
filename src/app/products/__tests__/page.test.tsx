import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProductsPage from '@/app/products/page';
import type { UseProductsResult } from '@/hooks/useProducts';
import { ProductDTO } from '@/types/product';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
const mockRefresh = jest.fn();
let mockLoadFailed = false;
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, loadFailed: mockLoadFailed, select: jest.fn(), refresh: mockRefresh }),
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

let mockPublicKey: string | null = 'GPRODUCTSPAGE' + 'A'.repeat(43);
jest.mock('@/store/authStore', () => {
  // A wallet account whose id is its address, so the hooks' account key reads as the wallet.
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null, account: mockPublicKey === null ? null : { id: mockPublicKey, email: null, wallet: mockPublicKey, method: 'WALLET', google: false } });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useWalletLink: () => ({ link: jest.fn(), wallets: ['Varial'], isLinking: false, error: null, clearError: jest.fn() }),
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
const mockUseProducts = jest.fn();
jest.mock('@/hooks/useProducts', () => ({ useProducts: (key: string | null) => mockUseProducts(key) }));

const item = (id: string, name: string): ProductDTO => ({ id, name, description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 10, lowStockThreshold: 2 });
const hook = (products: ProductDTO[]): UseProductsResult => ({ products, isLoading: false, isOffline: false, loadFailed: false, loadMessage: null, retryLoad: jest.fn(), addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() });

beforeEach(() => {
  mockPublicKey = 'GPRODUCTSPAGE' + 'A'.repeat(43);
  mockHydrated = true;
  mockLoadFailed = false;
  mockUseProducts.mockReset().mockReturnValue(hook([item('p1', 'Mug'), item('p2', 'Plate')]));
});

test('a connected owner sees the product list, search and form on their own page', () => {
  render(<ProductsPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Products' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to builder' })).toHaveAttribute('href', '/');
  expect(screen.getByLabelText('Search products')).toBeInTheDocument();
  expect(screen.getByText('Mug')).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toBeInTheDocument();
});

test('products load for the connected wallet only', () => {
  render(<ProductsPage />);
  expect(mockUseProducts).toHaveBeenLastCalledWith('GPRODUCTSPAGE' + 'A'.repeat(43));
});

test('signed out it asks to sign in, loads nothing and shows no product data', () => {
  mockPublicKey = null;
  mockUseProducts.mockReturnValue(hook([]));
  render(<ProductsPage />);
  expect(screen.getByText('Sign in to manage your products.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to the builder' })).toHaveAttribute('href', '/');
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  expect(mockUseProducts).toHaveBeenLastCalledWith(null);
});

test('before the stored session is read nothing is shown, so there is no flash of the wrong state', () => {
  mockHydrated = false;
  render(<ProductsPage />);
  expect(screen.queryByText('Sign in to manage your products.')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  expect(mockUseProducts).toHaveBeenLastCalledWith(null);
});

test('when the stores cannot be loaded it says so with a retry, not an empty product list', async () => {
  mockLoadFailed = true;
  mockUseProducts.mockReturnValue(hook([]));
  render(<ProductsPage />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your stores.");
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  expect(mockUseProducts).toHaveBeenLastCalledWith(null);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mockRefresh).toHaveBeenCalled();
});

test('products that could not be loaded show an error with a retry, not an empty list', async () => {
  const retryLoad = jest.fn();
  mockUseProducts.mockReturnValue({ ...hook([]), loadFailed: true, retryLoad });
  render(<ProductsPage />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your products.");
  expect(screen.queryByLabelText('Search products')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retryLoad).toHaveBeenCalledTimes(1);
});
