import { render, screen } from '@testing-library/react';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { DEFAULT_THEME } from '@/hooks/useStoreLayout';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent } from '@/types/store';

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
