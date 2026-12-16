import { StorefrontView } from '@/components/storefront/StorefrontView';
import { fireEvent, render, screen } from '@testing-library/react';
import { readableTextOn } from '@/lib/blockLayout';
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
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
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
  expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/s/gabc/about');
});

test('hero button to Home resolves to the base path', () => {
  renderBlock(hero({ buttonLabel: 'Home', buttonLink: link({ kind: 'page', pageId: 'home' }) }));
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/s/gabc');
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
  const props = { theme, store: { handle: 'gabc', ownerWallet: 'GABC' }, productsLoading: false, pages, basePath: '/s/gabc' };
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
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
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
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
      pageNotFound={false}
      activeSlug={null}
      navigation={null}
    />,
  );
  expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute('href', '/s/gabc/about');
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
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={products as never}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
    />,
  );
  expect(screen.getByPlaceholderText('Search products...')).toHaveClass('mb-4');
});

describe('grid cell and appearance', () => {
  const withLayout = (c: StoreComponent, layout: Partial<NonNullable<StoreComponent['layout']>>): StoreComponent => ({
    ...c,
    layout: { span: 12, minHeight: 'auto', padding: 'default', background: null, corners: 'default', ...layout },
  });
  const cell = (container: HTMLElement) => container.firstElementChild as HTMLElement;
  const box = (container: HTMLElement) => cell(container).firstElementChild as HTMLElement;

  test('a legacy block sits in a full-width cell with no extras', () => {
    const { container } = renderBlock(hero());
    expect(cell(container)).toHaveClass('col-span-12');
    expect(cell(container).className).not.toMatch(/md:|min-h-/);
    expect(cell(container).getAttribute('style')).toBeNull();
  });

  test.each([
    [3, 'md:col-span-3'],
    [4, 'md:col-span-4'],
    [6, 'md:col-span-6'],
    [8, 'md:col-span-8'],
    [9, 'md:col-span-9'],
  ] as const)('span %i uses %s', (span, cls) => {
    const { container } = renderBlock(withLayout(hero(), { span }));
    expect(cell(container)).toHaveClass('col-span-12', cls);
  });

  test('minHeight md adds min-h-80', () => {
    const { container } = renderBlock(withLayout(hero(), { minHeight: 'md' }));
    expect(cell(container)).toHaveClass('min-h-80');
  });

  test('padding none removes the hero p-10; corners square removes rounded-lg', () => {
    const { container } = renderBlock(withLayout(hero(), { padding: 'none', corners: 'square' }));
    expect(box(container)).toHaveClass('p-0', 'rounded-none');
    expect(box(container)).not.toHaveClass('p-10');
    expect(box(container)).not.toHaveClass('rounded-lg');
  });

  test('a background sets backgroundColor and the readable text colour', () => {
    const base = createComponent('TEXT_BLOCK', 't', 0);
    const light = renderBlock(withLayout(base, { background: '#ffffff' }));
    expect(box(light.container)).toHaveStyle({ backgroundColor: '#ffffff', color: '#0f172a' });
    const dark = renderBlock(withLayout(base, { background: '#000000' }));
    expect(box(dark.container)).toHaveStyle({ backgroundColor: '#000000', color: '#ffffff' });
  });

  test('the hero text follows the theme primary: dark on Sunset orange, white on a dark primary', () => {
    const { container } = render(
      <ComponentRenderer component={hero()} theme={{ ...theme, primaryColor: '#f97316' }} store={{ handle: 'g', ownerWallet: 'G' }} products={[]} productsLoading={false} pages={pages} basePath="/s" />,
    );
    expect(box(container)).toHaveStyle({ color: '#0f172a' });
    const dark = render(
      <ComponentRenderer component={hero()} theme={{ ...theme, primaryColor: '#1e293b' }} store={{ handle: 'g', ownerWallet: 'G' }} products={[]} productsLoading={false} pages={pages} basePath="/s" />,
    );
    expect(box(dark.container)).toHaveStyle({ color: '#ffffff' });
  });

  test('the hero button stays readable on a light hero', () => {
    const { container } = renderBlock(withLayout(hero({ buttonLabel: 'Go', buttonLink: link({ kind: 'url', href: 'https://x.com' }) }), { background: '#ffffff' }));
    expect(screen.getByRole('link', { name: 'Go' })).toHaveStyle({ backgroundColor: '#0f172a', color: '#ffffff' });
    expect(container).toBeTruthy();
  });

  test('an invalid stored layout renders as col-span-12 without throwing', () => {
    const bad = { ...hero(), layout: { span: 5, minHeight: 'huge', padding: 'x', background: 'red', corners: 'y' } } as unknown as StoreComponent;
    const { container } = renderBlock(bad);
    expect(cell(container)).toHaveClass('col-span-12');
    expect(cell(container).className).not.toMatch(/md:|min-h-/);
  });

  test('product grid and contact form honour padding, corners and background', () => {
    const grid = renderBlock(withLayout(createComponent('PRODUCT_GRID', 'g', 0), { padding: 'compact', background: '#000000' }));
    expect(box(grid.container)).toHaveClass('p-4');
    expect(box(grid.container)).toHaveStyle({ backgroundColor: '#000000' });
    const form = renderBlock(withLayout(createComponent('CONTACT_FORM', 'c', 0), { padding: 'none', corners: 'square' }));
    expect(box(form.container)).toHaveClass('p-0', 'rounded-none');
    expect(box(form.container)).not.toHaveClass('p-6');
  });
});

describe('hero background image', () => {
  const IMG = 'https://example.com/hero.jpg';
  const heroBox = (container: HTMLElement) => (container.firstElementChild as HTMLElement).firstElementChild as HTMLElement;

  test('a hero with a valid imageUrl renders a decorative image behind the text', () => {
    const { container } = renderBlock(hero({ title: 'Hi', imageUrl: IMG }));
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', IMG);
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(heroBox(container)).toContainElement(img);
    expect(heroBox(container)).toHaveStyle({ color: '#ffffff' });
    const overlay = container.querySelector('.bg-black\\/60');
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveClass('bg-black/60');
  });

  test('a hero without an image renders exactly as before', () => {
    const { container } = renderBlock(hero({ title: 'Hi' }));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.bg-black\\/60')).toBeNull();
  });

  test.each(['javascript:alert(1)', 'data:image/png;base64,AAAA'])('a hero with an unsafe imageUrl renders no image and keeps the theme colours (%s)', (imageUrl) => {
    const { container } = renderBlock(hero({ imageUrl }));
    expect(container.querySelector('img')).toBeNull();
    expect(heroBox(container)).toHaveStyle({ backgroundColor: theme.primaryColor, color: readableTextOn(theme.primaryColor) });
  });

  test('a hero image that fails to load is removed and the theme colours and readable text return', () => {
    const { container } = renderBlock(hero({ imageUrl: IMG }));
    fireEvent.error(container.querySelector('img') as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(heroBox(container)).toHaveStyle({ backgroundColor: theme.primaryColor, color: readableTextOn(theme.primaryColor) });
  });
});

describe('a block with nothing to show', () => {
  test('the storefront cell hides itself when the block renders nothing, and keeps its size otherwise', () => {
    const btn = createComponent('BUTTON', 'b1', 0);
    const { container, unmount } = renderBlock(btn);
    expect(container.firstElementChild).toBeEmptyDOMElement();
    expect(container.firstElementChild).toHaveClass('empty:hidden');
    unmount();
    const shown = renderBlock(hero());
    expect(shown.container.firstElementChild).not.toBeEmptyDOMElement();
  });
});
