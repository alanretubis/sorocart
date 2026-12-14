import { render, screen } from '@testing-library/react';
import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StorePage } from '@/types/store';

const mockPublished = jest.fn();
jest.mock('@/hooks/usePublishedStore', () => ({ usePublishedStore: (k: string) => mockPublished(k) }));
jest.mock('@/hooks/useProducts', () => ({ useProducts: () => ({ products: [], isLoading: false }) }));

const text = (id: string, content: string): StoreComponent => ({
  ...createComponent('TEXT_BLOCK', id, 0),
  props: { heading: '', content },
}) as StoreComponent;

const state = (components: StoreComponent[], pages: StorePage[], extra = {}) =>
  mockPublished.mockReturnValue({ components, theme: DEFAULT_THEME, pages, navigation: null, isLoading: false, error: false, ...extra });

const about: StorePage = { id: 'p1', title: 'About', slug: 'about', components: [text('a1', 'About body')] };

test('Home shows the home blocks', () => {
  state([text('h1', 'Home body')], [about]);
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.getByText('Home body')).toBeInTheDocument();
});

test('an extra page shows its own blocks', () => {
  state([text('h1', 'Home body')], [about]);
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="about" />);
  expect(screen.getByText('About body')).toBeInTheDocument();
  expect(screen.queryByText('Home body')).not.toBeInTheDocument();
});

test('a published store with an unknown slug shows the not-found message', () => {
  state([text('h1', 'Home body')], [about]);
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="nope" />);
  expect(screen.getByText("We couldn't find that page.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/s/GABC');
});

test('a store with no published snapshot at an extra-page address says it is not set up', () => {
  state([], []);
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="about" />);
  expect(screen.getByText("This store hasn't been set up yet.")).toBeInTheDocument();
  expect(screen.queryByText("We couldn't find that page.")).not.toBeInTheDocument();
});

test('a published store with empty Home but pages still resolves its pages', () => {
  state([], [about]);
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="nope" />);
  expect(screen.getByText("We couldn't find that page.")).toBeInTheDocument();
});

test('keeps the loading and error states', () => {
  state([], [], { isLoading: true });
  const { unmount } = render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.getByText('Loading store...')).toBeInTheDocument();
  unmount();
  state([], [], { error: true });
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.getByText(/temporarily unavailable/)).toBeInTheDocument();
});

test('shows the published navigation, with links under the store address', () => {
  state([text('h1', 'Home body')], [about], { navigation: { style: 'navbar' as const, brand: 'Acme', links: [{ id: 'l1', label: 'About us', target: { kind: 'page' as const, pageId: 'p1' } }] } });
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/s/GABC/about');
});

test('shows no navigation when nothing is published', () => {
  state([], [], { navigation: { style: 'navbar' as const, brand: 'Acme', links: [{ id: 'l1', label: 'About us', target: { kind: 'page' as const, pageId: 'p1' } }] } });
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

describe('product results page', () => {
  test('slug products with no such page shows the listing', () => {
    state([text('h1', 'Home body')], [about]);
    render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="products" search={{ q: ['mug'] }} />);
    expect(screen.getByText('No products match “mug”.')).toBeInTheDocument();
    expect(screen.queryByText("We couldn't find that page.")).not.toBeInTheDocument();
  });
  test('an owner page with slug products wins', () => {
    const owned: StorePage = { id: 'p2', title: 'Products', slug: 'products', components: [text('o1', 'Owner products')] };
    state([text('h1', 'Home body')], [owned]);
    render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="products" />);
    expect(screen.getByText('Owner products')).toBeInTheDocument();
    expect(screen.queryByText('All products')).not.toBeInTheDocument();
  });
  test('is not shown when nothing is published', () => {
    state([], []);
    render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} slug="products" />);
    expect(screen.getByText("This store hasn't been set up yet.")).toBeInTheDocument();
    expect(screen.queryByText('All products')).not.toBeInTheDocument();
  });
});

test('a store marked unavailable shows only the neutral unavailable copy', () => {
  state([text('h1', 'Home body')], [about], { available: false });
  render(<PublishedStorefront store={{ handle: 'GABC', ownerWallet: 'GABC' }} />);
  expect(screen.getByRole('heading', { name: 'This store is temporarily unavailable.' })).toBeInTheDocument();
  expect(screen.queryByText('Home body')).not.toBeInTheDocument();
});
