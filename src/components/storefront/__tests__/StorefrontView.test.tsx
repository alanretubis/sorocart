import { render, screen } from '@testing-library/react';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { DEFAULT_THEME } from '@/hooks/useStoreLayout';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StoreNavigation } from '@/types/store';

const renderView = (props: { components?: StoreComponent[]; pageNotFound?: boolean; activeSlug?: string | null }) =>
  render(
    <StorefrontView
      components={props.components ?? []}
      theme={DEFAULT_THEME}
      publicKey="GABC"
      products={[]}
      productsLoading={false}
      pages={[]}
      basePath="/store/GABC"
      pageNotFound={props.pageNotFound ?? false}
      activeSlug={props.activeSlug === undefined ? null : props.activeSlug}
      navigation={null}
    />,
  );

test('an unknown slug shows "We couldn\'t find that page." with a link to basePath', () => {
  renderView({ pageNotFound: true, activeSlug: 'nope' });
  expect(screen.getByText("We couldn't find that page.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/store/GABC');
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
        publicKey="GABC"
        products={[]}
        productsLoading={false}
        pages={[]}
        basePath="/store/GABC"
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
