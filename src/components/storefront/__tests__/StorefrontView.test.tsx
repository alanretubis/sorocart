import { render, screen } from '@testing-library/react';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StoreNavigation } from '@/types/store';

beforeEach(() => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ account: null }) } as Response));
});

const renderView = (props: { components?: StoreComponent[]; pageNotFound?: boolean; activeSlug?: string | null; preview?: boolean; navigation?: StoreNavigation | null }) =>
  render(
    <StorefrontView
      components={props.components ?? []}
      theme={DEFAULT_THEME}
      store={{ handle: 'GABC', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={[]}
      basePath="/s/GABC"
      pageNotFound={props.pageNotFound ?? false}
      activeSlug={props.activeSlug === undefined ? null : props.activeSlug}
      navigation={props.navigation ?? null}
      preview={props.preview}
    />,
  );

test('an unknown slug shows "We couldn\'t find that page." with a link to basePath', () => {
  renderView({ pageNotFound: true, activeSlug: 'nope' });
  expect(screen.getByText("We couldn't find that page.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/s/GABC');
  expect(screen.queryByText("This store hasn't been set up yet.")).not.toBeInTheDocument();
});

test('an empty extra page shows "This page doesn\'t have any content yet."', () => {
  renderView({ activeSlug: 'about' });
  expect(screen.getByText("This page doesn't have any content yet.")).toBeInTheDocument();
  expect(screen.queryByText("This store hasn't been set up yet.")).not.toBeInTheDocument();
});

test('an unpublished store still shows "This store hasn\'t been set up yet."', () => {
  renderView({});
  expect(screen.getByText("This store hasn't been set up yet.")).toBeInTheDocument();
});

test('blocks render when the page has them', () => {
  renderView({ components: [createComponent('TEXT_BLOCK', 't1', 0)], activeSlug: 'about' });
  expect(screen.getByText('Edit this text...')).toBeInTheDocument();
});

describe('navigation', () => {
  const navigation: StoreNavigation = {
    style: 'navbar',
    brand: 'Acme',
    links: [{ id: 'l1', label: 'Home', target: { kind: 'page', pageId: 'home' } }],
  };
  const renderWithNav = (over: { pageNotFound?: boolean; activeSlug?: string | null; style?: 'navbar' | 'sidebar'; navigation?: StoreNavigation | null }) =>
    render(
      <StorefrontView
        components={[]}
        theme={DEFAULT_THEME}
        store={{ handle: 'GABC', ownerWallet: 'GABC' }}
        products={[]}
        productsLoading={false}
        pages={[]}
        basePath="/s/GABC"
        pageNotFound={over.pageNotFound ?? false}
        activeSlug={over.activeSlug === undefined ? null : over.activeSlug}
        navigation={over.navigation === undefined ? { ...navigation, style: over.style ?? 'navbar' } : over.navigation}
      />,
    );

  test('shows navigation on an empty page and on the not-found page', () => {
    const { unmount } = renderWithNav({ activeSlug: null });
    expect(screen.getByRole('navigation', { name: 'Store navigation' })).toBeInTheDocument();
    unmount();
    renderWithNav({ pageNotFound: true, activeSlug: 'nope' });
    expect(screen.getByRole('navigation', { name: 'Store navigation' })).toBeInTheDocument();
  });

  test('shows no navigation when there is none', () => {
    renderWithNav({ navigation: null });
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  test('the sidebar sits beside the content from md and keeps the footer', () => {
    renderWithNav({ style: 'sidebar' });
    expect(screen.getByRole('navigation')).toHaveClass('md:w-56');
    expect(screen.getByRole('navigation').parentElement).toHaveClass('md:flex-row');
    expect(screen.getByText(/Powered by SoroCart/)).toBeInTheDocument();
  });
});

describe('grid', () => {
  test('two span 6 blocks share one grid container', () => {
    const layout = { span: 6 as const, minHeight: 'auto' as const, padding: 'default' as const, background: null, corners: 'default' as const };
    const a = { ...createComponent('TEXT_BLOCK', 'a', 0), layout };
    const b = { ...createComponent('TEXT_BLOCK', 'b', 1), layout };
    const { container } = renderView({ components: [a, b] });
    const grid = container.querySelector('.grid.grid-cols-12') as HTMLElement;
    expect(grid.children).toHaveLength(2);
    expect(grid.children[0]).toHaveClass('md:col-span-6');
    expect(grid.children[1]).toHaveClass('md:col-span-6');
  });

  test('a sidebar navigation still lays the page out beside the content', () => {
    const { container } = render(
      <StorefrontView
        components={[createComponent('TEXT_BLOCK', 't', 0)]}
        theme={DEFAULT_THEME}
        store={{ handle: 'GABC', ownerWallet: 'GABC' }}
        products={[]}
        productsLoading={false}
        pages={[]}
        basePath="/s/GABC"
        pageNotFound={false}
        activeSlug={null}
        navigation={{ style: 'sidebar', brand: 'Acme', links: [] }}
      />,
    );
    expect(container.firstElementChild).toHaveClass('flex', 'flex-col', 'md:flex-row');
    expect(container.querySelector('.grid.grid-cols-12')).not.toBeNull();
  });
});

describe('listing', () => {
  test('shows the listing instead of the page blocks, with the navigation', () => {
    render(
      <StorefrontView
        components={[createComponent('TEXT_BLOCK', 't1', 0)]}
        theme={DEFAULT_THEME}
        store={{ handle: 'GABC', ownerWallet: 'GABC' }}
        products={[]}
        productsLoading={false}
        pages={[]}
        basePath="/s/GABC"
        pageNotFound={false}
        activeSlug="products"
        navigation={{ style: 'navbar', brand: 'Acme', links: [] }}
        listing={{ query: 'mug', sort: 'default' }}
      />,
    );
    expect(screen.getByText('No products match “mug”.')).toBeInTheDocument();
    expect(screen.queryByText('Edit this text...')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Store navigation' })).toBeInTheDocument();
  });
});

test('the public page offers shopper sign-in, and the owner preview does not', async () => {
  const { unmount } = renderView({});
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  unmount();
  (global.fetch as jest.Mock).mockClear(); // the live page reads the session and the cart
  renderView({ preview: true });
  expect(screen.queryByRole('button', { name: 'Sign in with Google' })).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('custom content replaces the page content and the empty-store message', () => {
  render(
    <StorefrontView
      components={[]} theme={DEFAULT_THEME} store={{ handle: 'GABC', ownerWallet: 'GABC' }} products={[]} productsLoading={false} pages={[]} basePath="/s/GABC"
      pageNotFound={false} activeSlug={null} navigation={null} custom={<p>Custom body</p>}
    />,
  );
  expect(screen.getByText('Custom body')).toBeInTheDocument();
  expect(screen.queryByText("This store hasn't been set up yet.")).not.toBeInTheDocument();
});

describe('where the shopper controls sit', () => {
  const shopperGroup = () => screen.findByRole('group', { name: 'Shopper account' });
  const navigation = (style: StoreNavigation['style']): StoreNavigation => ({ style, brand: 'Acme', links: [] });

  test.each(['header', 'navbar'] as const)('with a %s, in the top bar of the navigation', async (style) => {
    renderView({ navigation: navigation(style) });
    expect(screen.getByRole('navigation', { name: 'Store navigation' })).toContainElement(await shopperGroup());
    expect(screen.getAllByRole('group', { name: 'Shopper account' })).toHaveLength(1);
  });

  test.each([['a sidebar', navigation('sidebar')], ['no navigation', null]] as const)('with %s, at the top of the page content', async (_, nav) => {
    renderView({ navigation: nav });
    const group = await shopperGroup();
    const landmark = screen.queryByRole('navigation', { name: 'Store navigation' });
    if (landmark) expect(landmark).not.toContainElement(group);
    expect(screen.getAllByRole('group', { name: 'Shopper account' })).toHaveLength(1);
  });

  test('the owner preview shows none, wherever the navigation is', () => {
    renderView({ navigation: navigation('header'), preview: true });
    expect(screen.queryByRole('group', { name: 'Shopper account' })).not.toBeInTheDocument();
  });
});
