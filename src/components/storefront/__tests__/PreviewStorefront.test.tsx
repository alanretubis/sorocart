import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StorePage } from '@/types/store';

const mockLayout = jest.fn();
const mockPublish = jest.fn();
jest.mock('@/hooks/useStoreLayout', () => ({
  ...jest.requireActual('@/hooks/useStoreLayout'),
  useStoreLayout: (k: string) => mockLayout(k),
}));
let mockProductsState: Record<string, unknown> = { products: [], isLoading: false };
jest.mock('@/hooks/useProducts', () => ({ useProducts: () => mockProductsState }));
jest.mock('@/hooks/useStorePublish', () => ({
  useStorePublish: () => ({ error: null, publish: mockPublish }),
}));

const text = (id: string, content: string): StoreComponent => ({
  ...createComponent('TEXT_BLOCK', id, 0),
  props: { heading: '', content },
}) as StoreComponent;

const about: StorePage = { id: 'p1', title: 'About', slug: 'about', components: [text('a1', 'About draft')] };

const refreshDraft = jest.fn();
const layout = (components: StoreComponent[], pages: StorePage[], extra = {}) =>
  mockLayout.mockReturnValue({
    components, theme: DEFAULT_THEME, pages, isLoading: false, loadError: false, retryLoad: jest.fn(), refreshDraft, ...extra,
  });

beforeEach(() => {
  mockProductsState = { products: [], isLoading: false };
  jest.clearAllMocks();
  refreshDraft.mockResolvedValue('unchanged');
  mockPublish.mockResolvedValue(true);
});

test('shows the banner and the draft of an extra page', () => {
  layout([text('h1', 'Home draft')], [about]);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="about" />);
  expect(screen.getByText(/this is your draft/)).toBeInTheDocument();
  expect(screen.getByText('About draft')).toBeInTheDocument();
});

test('a deleted page shows the not-found message linking to the preview home', () => {
  layout([text('h1', 'Home draft')], []);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="about" />);
  expect(screen.getByText("We couldn't find that page.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/s/GABC/preview');
});

test('publishing refetches first, then shows the notice with a link to this live page', async () => {
  layout([text('h1', 'Home draft')], [about]);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="about" />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  await waitFor(() => expect(screen.getByText(/Published\./)).toBeInTheDocument());
  expect(refreshDraft).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'View live store' })).toHaveAttribute('href', '/s/GABC/about');
});

test('the live link goes Home when the page no longer exists', async () => {
  layout([text('h1', 'Home draft')], []);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="about" />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  await waitFor(() => expect(screen.getByText(/Published\./)).toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'View live store' })).toHaveAttribute('href', '/s/GABC');
});

test('the live link keeps the results address, search, and filters', async () => {
  layout([text('h1', 'Home draft')], [about]);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="products"
    search={{ q: ' mug ', sort: 'price-asc', category: 'Kitchen & Dining', inStock: '1', onSale: '1' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  await waitFor(() => expect(screen.getByText(/Published\./)).toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'View live store' })).toHaveAttribute(
    'href', '/s/GABC/products?q=mug&sort=price-asc&category=kitchen+%26+dining&inStock=1&onSale=1',
  );
});

test('the live link to the results page has no query when there is none', async () => {
  layout([text('h1', 'Home draft')], [about]);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="products" />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  await waitFor(() => expect(screen.getByText(/Published\./)).toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'View live store' })).toHaveAttribute('href', '/s/GABC/products');
});

test('shows the draft-changed notice and publishes nothing', async () => {
  refreshDraft.mockResolvedValue('changed');
  layout([text('h1', 'Home draft')], [about]);
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  await waitFor(() => expect(screen.getByText(/Your draft changed/)).toBeInTheDocument());
  expect(mockPublish).not.toHaveBeenCalled();
});

test('a load error offers Try again', () => {
  const retryLoad = jest.fn();
  layout([], [], { loadError: true, retryLoad });
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retryLoad).toHaveBeenCalled();
});

test('shows the draft navigation, with links under the preview address', () => {
  layout([text('h1', 'Home draft')], [about], { navigation: { style: 'navbar' as const, brand: 'Acme', links: [{ id: 'l1', label: 'About us', target: { kind: 'page' as const, pageId: 'p1' } }] } });
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" />);
  expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/s/GABC/preview/about');
});

describe('product results page', () => {
  test('slug products with no such page shows the listing', () => {
    layout([text('h1', 'Home draft')], [about]);
    render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="products" search={{ q: 'mug' }} />);
    expect(screen.getByText('No products match “mug”.')).toBeInTheDocument();
  });
  test('an owner page with slug products wins', () => {
    const owned: StorePage = { id: 'p2', title: 'Products', slug: 'products', components: [text('o1', 'Owner products')] };
    layout([text('h1', 'Home draft')], [owned]);
    render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" slug="products" />);
    expect(screen.getByText('Owner products')).toBeInTheDocument();
    expect(screen.queryByText('All products')).not.toBeInTheDocument();
  });
});

test('publishing is refused with the reason when another account is signed in', async () => {
  refreshDraft.mockResolvedValue('failed');
  layout([text('h1', 'Home draft')], [], { accountChanged: true });
  render(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" />);
  expect(mockLayout).toHaveBeenCalledWith('acct-1');
  fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('You are now signed in to a different account. Reload this page to continue.');
  expect(mockPublish).not.toHaveBeenCalled();
  expect(screen.getByText('Home draft')).toBeInTheDocument();
});

test('after a product retry that works, keyboard focus goes to the draft banner', async () => {
  layout([text('h1', 'Home draft')], []);
  const view = <PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" />;
  mockProductsState = { products: [], isLoading: false, loadFailed: true, loadMessage: null, retryLoad: async () => undefined };
  const { rerender } = render(view);
  const retry = screen.getByRole('button', { name: 'Try again' });
  retry.focus();
  fireEvent.click(retry);
  await screen.findByText(/That didn't work/);
  mockProductsState = { products: [], isLoading: false, loadFailed: false };
  rerender(<PreviewStorefront accountId="acct-1" store={{ handle: 'GABC', ownerWallet: 'GABC' }} storeId="s1" search={{}} />);
  expect(screen.getByText(/this is your draft/)).toHaveFocus();
});
