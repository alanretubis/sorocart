import { render, screen } from '@testing-library/react';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { DEFAULT_THEME } from '@/lib/themePresets';

jest.mock('@/hooks/usePublishedStore');
const store = (over: Record<string, unknown> = {}) => (usePublishedStore as jest.Mock).mockReturnValue({
  components: [], theme: DEFAULT_THEME, pages: [], navigation: null, isLoading: false, error: false, ...over,
});
beforeEach(() => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ account: null, cart: null }) } as Response));
});

test('shows its content inside the store frame with the shopper controls', async () => {
  store();
  render(<ShopperPage store={{ handle: 'GABC', ownerWallet: 'GABC' }}><p>Inner content</p></ShopperPage>);
  expect(screen.getByText('Inner content')).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  expect(screen.getByText(/Powered by SoroCart/)).toBeInTheDocument();
});

test('shows a loading status while the store loads and an unavailable message on error', () => {
  store({ isLoading: true });
  const { unmount } = render(<ShopperPage store={{ handle: 'GABC', ownerWallet: 'GABC' }}><p>Inner content</p></ShopperPage>);
  expect(screen.getByRole('status')).toHaveTextContent('Loading store');
  expect(screen.queryByText('Inner content')).not.toBeInTheDocument();
  unmount();
  store({ error: true });
  render(<ShopperPage store={{ handle: 'GABC', ownerWallet: 'GABC' }}><p>Inner content</p></ShopperPage>);
  expect(screen.getByRole('alert')).toHaveTextContent('temporarily unavailable');
});
