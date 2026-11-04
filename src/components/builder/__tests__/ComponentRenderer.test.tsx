import { StorefrontView } from '@/components/storefront/StorefrontView';
import { render, screen } from '@testing-library/react';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent, normalizeComponents } from '@/lib/storeContent';
import { LinkTarget, StoreComponent, StorePage } from '@/types/store';

const theme = THEME_PRESETS[0].theme;
const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];

const renderBlock = (component: StoreComponent) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      publicKey="GABC"
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/store/GABC"
    />,
  );

const hero = (props: Partial<Extract<StoreComponent, { type: 'HERO' }>['props']> = {}): StoreComponent => {
  const base = createComponent('HERO', 'h1', 0);
  if (base.type !== 'HERO') throw new Error('unreachable');
  return { ...base, props: { ...base.props, ...props } };
};

const link = (l: LinkTarget) => l;

test('hero renders title, subtitle and a button link to the resolved address', () => {
  renderBlock(hero({ title: 'Hello', subtitle: 'Sub', buttonLabel: 'Go', buttonLink: link({ kind: 'page', pageId: 'p1' }) }));
  expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument();
  expect(screen.getByText('Sub')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/store/GABC/about');
});

test('hero button to Home resolves to the base path', () => {
  renderBlock(hero({ buttonLabel: 'Home', buttonLink: link({ kind: 'page', pageId: 'home' }) }));
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/store/GABC');
});

test('hero with an empty title renders no invented text', () => {
  const { container } = renderBlock(hero({ title: '' }));
  expect(container).not.toHaveTextContent('Welcome to my Store');
  expect(screen.queryByRole('heading')).not.toBeInTheDocument();
});

test('text block with empty content renders no invented text', () => {
  const base = createComponent('TEXT_BLOCK', 't', 0);
  const { container } = renderBlock({ ...base, props: { heading: '', content: '' } } as StoreComponent);
  expect(container).not.toHaveTextContent('Custom Text Block');
});

test('hero hides its button when the label is empty or the link does not resolve', () => {
  const { unmount } = renderBlock(hero({ buttonLabel: '', buttonLink: link({ kind: 'url', href: 'https://x.com' }) }));
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  unmount();
  const second = renderBlock(hero({ buttonLabel: 'Go', buttonLink: link({ kind: 'page', pageId: 'gone' }) }));
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(second.container).not.toHaveTextContent('Go');
  second.unmount();
  renderBlock(hero({ buttonLabel: 'Go', buttonLink: null }));
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

test('hero with a stored javascript: link renders no anchor with that href', () => {
  const { container } = renderBlock(hero({ buttonLabel: 'Go', buttonLink: link({ kind: 'url', href: 'javascript:alert(1)' }) }));
  expect(container.querySelector('a')).toBeNull();
  expect(container.innerHTML).not.toContain('javascript:');
});

test('an outside hero button opens in a new tab with rel="noopener noreferrer"', () => {
  renderBlock(hero({ buttonLabel: 'Out', buttonLink: link({ kind: 'url', href: 'https://example.com' }) }));
  const a = screen.getByRole('link', { name: 'Out' });
  expect(a).toHaveAttribute('href', 'https://example.com');
  expect(a).toHaveAttribute('target', '_blank');
  expect(a).toHaveAttribute('rel', 'noopener noreferrer');
});

test('an internal hero button does not open in a new tab', () => {
  renderBlock(hero({ buttonLabel: 'In', buttonLink: link({ kind: 'page', pageId: 'p1' }) }));
  expect(screen.getByRole('link', { name: 'In' })).not.toHaveAttribute('target');
});

test('text block preserves line breaks via whitespace-pre-wrap and renders markup as text', () => {
  const base = createComponent('TEXT_BLOCK', 't', 0);
  renderBlock({ ...base, props: { heading: 'Head', content: 'one\n<b>two</b>' } } as StoreComponent);
  expect(screen.getByRole('heading', { name: 'Head' })).toBeInTheDocument();
  const body = screen.getByText(/one/);
  expect(body).toHaveClass('whitespace-pre-wrap');
  expect(body.textContent).toBe('one\n<b>two</b>');
  expect(body.querySelector('b')).toBeNull();
});

test('product grid hides search when showSearch is false, and shows its heading', () => {
  const products = [
    { id: '1', name: 'Mug', description: '', imageUrl: null, priceAmount: 1, priceAssetCode: 'XLM', inventory: 5, lowStockThreshold: 1 },
  ];
  const grid = (showSearch: boolean) =>
    ({ ...createComponent('PRODUCT_GRID', 'g', 0), props: { heading: 'Shop all', showSearch } }) as StoreComponent;
  const props = { theme, publicKey: 'GABC', productsLoading: false, pages, basePath: '/store/GABC' };
  const { rerender } = render(
    <ComponentRenderer component={grid(false)} products={products as never} {...props} />,
  );
  expect(screen.getByRole('heading', { name: 'Shop all' })).toBeInTheDocument();
  expect(screen.getByText('Mug')).toBeInTheDocument();
  expect(screen.queryByPlaceholderText('Search products...')).not.toBeInTheDocument();
  rerender(<ComponentRenderer component={grid(true)} products={products as never} {...props} />);
  expect(screen.getByPlaceholderText('Search products...')).toBeInTheDocument();
});

test('contact form shows the configured heading and intro', () => {
  const base = createComponent('CONTACT_FORM', 'c', 0);
  renderBlock({ ...base, props: { heading: 'Talk to us', intro: 'We reply fast.' } } as StoreComponent);
  expect(screen.getByRole('heading', { name: 'Talk to us' })).toBeInTheDocument();
  expect(screen.getByText('We reply fast.')).toBeInTheDocument();
  expect(screen.queryByText('Contact Us')).not.toBeInTheDocument();
});

test('legacy published blocks normalize and render without crashing', () => {
  const [legacyHero, legacyContact] = normalizeComponents([
    { id: 'h', type: 'HERO', position: 0, props: { title: 'Old shop' } },
    { id: 'c', type: 'CONTACT_FORM', position: 1, props: {} },
  ]);
  const { unmount } = renderBlock(legacyHero);
  expect(screen.getByRole('heading', { name: 'Old shop' })).toBeInTheDocument();
  unmount();
  renderBlock(legacyContact);
  expect(screen.getByRole('heading', { name: 'Contact Us' })).toBeInTheDocument();
});

test('on the canvas (interactive=false) the hero button is not a link', () => {
  const { container } = render(
    <ComponentRenderer
      component={hero({ buttonLabel: 'Go', buttonLink: link({ kind: 'page', pageId: 'p1' }) })}
      theme={theme}
      publicKey="GABC"
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/store/GABC"
      interactive={false}
    />,
  );
  expect(container.querySelector('a')).toBeNull();
  expect(screen.getByText('Go')).toBeInTheDocument();
});

test('through StorefrontView the hero button is a real link', () => {
  render(
    <StorefrontView
      components={[hero({ buttonLabel: 'Go', buttonLink: link({ kind: 'page', pageId: 'p1' }) })]}
      theme={theme}
      publicKey="GABC"
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/store/GABC"
      pageNotFound={false}
      activeSlug={null}
      navigation={null}
    />,
  );
  expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/store/GABC/about');
});

test('a legacy text block with only content renders it in italics', () => {
  const [legacy] = normalizeComponents([{ id: 't', type: 'TEXT_BLOCK', position: 0, props: { content: 'Old words' } }]);
  renderBlock(legacy);
  const body = screen.getByText('Old words');
  expect(body).toHaveClass('italic');
  expect(body).toHaveClass('whitespace-pre-wrap');
});

test('the hero subtitle has no opacity reduction', () => {
  renderBlock(hero({ subtitle: 'Sub' }));
  expect(screen.getByText('Sub').className).not.toMatch(/opacity/);
});

test('the grid search input keeps its bottom spacing', () => {
  const products = [
    { id: '1', name: 'Mug', description: '', imageUrl: null, priceAmount: 1, priceAssetCode: 'XLM', inventory: 5, lowStockThreshold: 1 },
  ];
  render(
    <ComponentRenderer
      component={createComponent('PRODUCT_GRID', 'g', 0)}
      theme={theme}
      publicKey="GABC"
      products={products as never}
      productsLoading={false}
      pages={pages}
      basePath="/store/GABC"
    />,
  );
  expect(screen.getByPlaceholderText('Search products...')).toHaveClass('mb-4');
});
