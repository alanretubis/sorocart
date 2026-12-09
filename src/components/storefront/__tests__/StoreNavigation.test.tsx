import { render, screen } from '@testing-library/react';
import { StoreNavigation } from '@/components/storefront/StoreNavigation';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreNavigation as Nav, StorePage } from '@/types/store';

const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];

const nav = (over: Partial<Nav> = {}): Nav => ({
  style: 'navbar',
  brand: 'Acme',
  links: [
    { id: 'l1', label: 'Home', target: { kind: 'page', pageId: 'home' } },
    { id: 'l2', label: 'About us', target: { kind: 'page', pageId: 'p1' } },
  ],
  ...over,
});

const renderNav = (navigation: Nav | null, activeSlug: string | null = null, basePath = '/store/GABC') =>
  render(
    <StoreNavigation navigation={navigation} pages={pages} basePath={basePath} activeSlug={activeSlug} theme={DEFAULT_THEME} />,
  );

test('renders a nav landmark labelled "Store navigation" with the brand and links', () => {
  renderNav(nav());
  const landmark = screen.getByRole('navigation', { name: 'Store navigation' });
  expect(landmark).toHaveTextContent('Acme');
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/store/GABC');
  expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/store/GABC/about');
});

test("the current page's link has aria-current=\"page\"", () => {
  renderNav(nav(), 'about');
  expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
});

test('Home is current when there is no active slug', () => {
  renderNav(nav(), null);
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'About us' })).not.toHaveAttribute('aria-current');
});

test("a link to a missing page isn't rendered", () => {
  renderNav(nav({ links: [{ id: 'x', label: 'Gone', target: { kind: 'page', pageId: 'deleted' } }] }));
  expect(screen.queryByRole('link', { name: 'Gone' })).not.toBeInTheDocument();
});

test("a stored javascript: link isn't rendered", () => {
  renderNav(nav({ links: [{ id: 'x', label: 'Evil', target: { kind: 'url', href: 'javascript:alert(1)' } }] }));
  expect(screen.queryByRole('link', { name: 'Evil' })).not.toBeInTheDocument();
});

test("a link with an empty label isn't rendered", () => {
  renderNav(nav({ links: [{ id: 'x', label: '   ', target: { kind: 'page', pageId: 'home' } }] }));
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

test('an outside link opens in a new tab with rel="noopener noreferrer" and is never current', () => {
  renderNav(nav({ links: [{ id: 'x', label: 'Blog', target: { kind: 'url', href: 'https://example.com/' } }] }));
  const link = screen.getByRole('link', { name: 'Blog' });
  expect(link).toHaveAttribute('href', 'https://example.com/');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link).not.toHaveAttribute('aria-current');
});

test('preview links stay under /preview', () => {
  renderNav(nav(), null, '/store/GABC/preview');
  expect(screen.getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/store/GABC/preview/about');
});

test('no navigation renders nothing', () => {
  const { container } = renderNav(null);
  expect(container).toBeEmptyDOMElement();
});

test('no brand and no visible links renders nothing', () => {
  const { container } = renderNav(nav({ brand: '  ', links: [] }));
  expect(container).toBeEmptyDOMElement();
});

test('the brand is shown as text, not markup', () => {
  renderNav(nav({ brand: '<b>Bold</b>' }));
  expect(screen.getByText('<b>Bold</b>')).toBeInTheDocument();
});

test('navbar and sidebar styles render different layouts', () => {
  const { unmount } = renderNav(nav());
  expect(screen.getByRole('navigation')).toHaveAttribute('data-style', 'navbar');
  unmount();
  renderNav(nav({ style: 'sidebar' }));
  expect(screen.getByRole('navigation')).toHaveAttribute('data-style', 'sidebar');
});

test('long labels wrap instead of overflowing', () => {
  renderNav(nav({ links: [{ id: 'x', label: 'a'.repeat(40), target: { kind: 'page', pageId: 'home' } }] }));
  expect(screen.getByRole('link')).toHaveClass('break-words');
});

test('the link list can shrink below its content width so long unbroken labels wrap on narrow screens', () => {
  renderNav(nav({ links: [{ id: 'x', label: 'W'.repeat(40), target: { kind: 'page', pageId: 'home' } }] }));
  expect(screen.getByRole('list')).toHaveClass('min-w-0', 'max-w-full');
});

describe('header style', () => {
  const header = (over: Partial<Nav> = {}) => nav({ style: 'header', ...over });

  test('the header style renders a search form that submits to the results address', () => {
    const { unmount } = renderNav(header());
    const form = screen.getByRole('search');
    expect(form).toHaveAttribute('action', '/store/GABC/products');
    expect(form).toHaveAttribute('method', 'get');
    const input = screen.getByRole('searchbox', { name: 'Search products' });
    expect(input).toHaveAttribute('name', 'q');
    expect(input).toHaveAttribute('maxlength', '100');
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    unmount();
    renderNav(header(), null, '/store/GABC/preview');
    expect(screen.getByRole('search')).toHaveAttribute('action', '/store/GABC/preview/products');
  });

  test('the search box shows a visible hint that stays readable on white', () => {
    renderNav(header());
    const input = screen.getByRole('searchbox', { name: 'Search products' });
    expect(input).toHaveAttribute('placeholder', 'Search products');
    expect(input.className).toContain('placeholder:text-slate-600');
  });

  test('the header shows its search even with no brand and no links', () => {
    renderNav(header({ brand: '', links: [] }));
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  test("the header lists the owner's links in a strip below the search", () => {
    renderNav(header(), 'about');
    const form = screen.getByRole('search');
    const about = screen.getByRole('link', { name: 'About us' });
    expect(about).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    expect(form.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('actions (the shopper controls)', () => {
  const withActions = (navigation: Nav) =>
    render(<StoreNavigation navigation={navigation} pages={pages} basePath="/store/GABC" activeSlug={null} theme={DEFAULT_THEME} actions={<button type="button">Account</button>} />);

  test('the header shows them in its top bar, after the search', () => {
    withActions(nav({ style: 'header' }));
    const landmark = screen.getByRole('navigation', { name: 'Store navigation' });
    const search = screen.getByRole('search');
    const account = screen.getByRole('button', { name: 'Account' });
    expect(landmark).toContainElement(account);
    expect(search.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.parentElement).toContainElement(account);
  });

  test('the navbar shows them beside the brand, even with no brand and no links', () => {
    withActions(nav());
    expect(screen.getByText('Acme').parentElement).toContainElement(screen.getByRole('button', { name: 'Account' }));
    withActions(nav({ brand: '', links: [] }));
    expect(screen.getAllByRole('navigation')[1]).toContainElement(screen.getAllByRole('button', { name: 'Account' })[1]);
  });

  test('the sidebar does not show them', () => {
    withActions(nav({ style: 'sidebar' }));
    expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
  });
});
