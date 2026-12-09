import { render, screen } from '@testing-library/react';
import { ProductListing } from '@/components/storefront/ProductListing';
import { ProductDTO } from '@/types/product';

const p = (id: string, name: string): ProductDTO => ({
  id, name, description: null, priceAmount: 1, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 1,
});
const PRODUCTS = [p('1', 'Ceramic mug'), p('2', 'Mug warmer')];

const renderListing = (over: Partial<React.ComponentProps<typeof ProductListing>> = {}) =>
  render(<ProductListing products={PRODUCTS} isLoading={false} query="" sort="default" basePath="/store/GABC" {...over} />);

test('shows "All products" with a count when there is no query', () => {
  renderListing();
  expect(screen.getByRole('heading', { name: 'All products' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('2 products');
});

test('shows the result count and query when searching', () => {
  const { rerender } = renderListing({ query: 'mug' });
  expect(screen.getByRole('heading', { name: 'Search results' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('2 results for “mug”');
  rerender(<ProductListing products={PRODUCTS} isLoading={false} query="warmer" sort="default" basePath="/store/GABC" />);
  expect(screen.getByRole('status')).toHaveTextContent('1 result for “warmer”');
  expect(screen.getAllByText('Mug warmer').length).toBeGreaterThan(0);
  expect(screen.queryByText('Ceramic mug')).not.toBeInTheDocument();
});

test('no matches says so and links to all products', () => {
  renderListing({ query: 'zzz' });
  expect(screen.getByText('No products match “zzz”.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View all products' })).toHaveAttribute('href', '/store/GABC/products');
});

test('the sort control is a GET form with a select named sort and a hidden q', () => {
  const { container } = renderListing({ query: 'mug', sort: 'name' });
  const select = screen.getByRole('combobox', { name: 'Sort by' });
  expect(select).toHaveAttribute('name', 'sort');
  expect(select).toHaveValue('name');
  const form = select.closest('form') as HTMLFormElement;
  expect(form).toHaveAttribute('method', 'get');
  expect(form).toHaveAttribute('action', '/store/GABC/products');
  expect(container.querySelector('input[type="hidden"][name="q"]')).toHaveValue('mug');
});

test('markup in the query is literal text', () => {
  const { container } = renderListing({ query: '<img src=x onerror=alert(1)>' });
  expect(screen.getByText('No products match “<img src=x onerror=alert(1)>”.')).toBeInTheDocument();
  expect(container.querySelector('img')).toBeNull();
});

test('loading shows a status', () => {
  renderListing({ isLoading: true });
  expect(screen.getByText('Loading products...')).toBeInTheDocument();
});

test('a query with quotes and percent sequences is shown as typed, and keeps the sort form value intact', () => {
  const q = `"'%41%`;
  const { container } = renderListing({ query: q, sort: 'name' });
  expect(screen.getByRole('status')).toHaveTextContent(`0 results for “${q}”`);
  expect(screen.getByText(`No products match “${q}”.`)).toBeInTheDocument();
  expect(container.querySelector('input[name="q"]')).toHaveValue(q);
});

test('the generated results page shows sale pricing through the shared card, only for valid discounts', () => {
  const sale = { id: 's', name: 'Teapot', description: null, priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 1, compareAtPrice: 14 };
  const bogus = { ...sale, id: 'b', name: 'Kettle', compareAtPrice: 10 };
  render(<ProductListing products={[sale, bogus]} isLoading={false} query="" sort="default" basePath="/store/GABC" />);
  expect(screen.getAllByText('Sale')).toHaveLength(1);
  expect(screen.getByText('Was 14.00 XLM')).toBeInTheDocument();
  expect(screen.getByText('Now 10.00 XLM')).toBeInTheDocument();
});
