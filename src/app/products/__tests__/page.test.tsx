import { render, screen } from '@testing-library/react';
import ProductsPage from '@/app/products/page';
import type { UseProductsResult } from '@/hooks/useProducts';
import { ProductDTO } from '@/types/product';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, select: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

let mockPublicKey: string | null = 'GPRODUCTSPAGE' + 'A'.repeat(43);
jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
const mockUseProducts = jest.fn();
jest.mock('@/hooks/useProducts', () => ({ useProducts: (key: string | null) => mockUseProducts(key) }));

const item = (id: string, name: string): ProductDTO => ({ id, name, description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 10, lowStockThreshold: 2 });
const hook = (products: ProductDTO[]): UseProductsResult => ({ products, isLoading: false, isOffline: false, addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() });

beforeEach(() => {
  mockPublicKey = 'GPRODUCTSPAGE' + 'A'.repeat(43);
  mockHydrated = true;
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

test('without a wallet it asks to connect, loads nothing and shows no product data', () => {
  mockPublicKey = null;
  mockUseProducts.mockReturnValue(hook([]));
  render(<ProductsPage />);
  expect(screen.getByText('Connect your wallet to manage your products.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to the builder' })).toHaveAttribute('href', '/');
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  expect(mockUseProducts).toHaveBeenLastCalledWith(null);
});

test('before the stored session is read nothing is shown, so there is no flash of the wrong state', () => {
  mockHydrated = false;
  render(<ProductsPage />);
  expect(screen.queryByText('Connect your wallet to manage your products.')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  expect(mockUseProducts).toHaveBeenLastCalledWith(null);
});
