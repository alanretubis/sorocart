import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProductGridBlock } from '../ProductGridBlock';
import { ProductDTO } from '@/types/product';

const products: ProductDTO[] = [
  { id: '1', name: 'Mug', description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 4, lowStockThreshold: 2 },
  { id: '2', name: 'Plate', description: null, priceAmount: 7, priceAssetCode: 'XLM', imageUrl: null, inventory: 4, lowStockThreshold: 2 },
] as ProductDTO[];

test('the search box is reachable by its label and filters products', async () => {
  render(<ProductGridBlock products={products} isLoading={false} heading="" showSearch />);
  const search = screen.getByLabelText('Search products');
  await userEvent.type(search, 'mug');
  expect(screen.getByText('Mug')).toBeInTheDocument();
  expect(screen.queryByText('Plate')).not.toBeInTheDocument();
});

test('the search box and the clear button show a keyboard focus style', async () => {
  render(<ProductGridBlock products={products} isLoading={false} heading="" showSearch />);
  const search = screen.getByLabelText('Search products');
  expect(search.className).toContain('focus-visible:');
  await userEvent.type(search, 'zzz');
  expect(screen.getByRole('button', { name: 'Clear search' }).className).toContain('focus-visible:');
});

test('the search box keeps the legacy storefront look instead of shadcn tokens', () => {
  render(<ProductGridBlock products={products} isLoading={false} heading="" showSearch />);
  const cls = screen.getByLabelText('Search products').className;
  expect(cls).toContain('bg-slate-50');
  expect(cls).toContain('border-slate-200');
  expect(cls).toContain('text-slate-800');
});

describe('columns', () => {
  const gridClass = (container: HTMLElement) => {
    const grid = container.querySelector('.grid');
    if (!grid) throw new Error('no grid');
    return grid.className;
  };

  test.each([
    [undefined, 'grid grid-cols-2 md:grid-cols-3 gap-4 my-4'],
    [2, 'grid grid-cols-2 gap-4 my-4'],
    [3, 'grid grid-cols-2 md:grid-cols-3 gap-4 my-4'],
    [4, 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 my-4'],
    [5, 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 my-4'],
  ] as const)('columns %s uses literal classes, in the grid and the loading skeleton', (columns, expected) => {
    const { container, rerender } = render(
      <ProductGridBlock products={products} isLoading={false} heading="" showSearch={false} columns={columns} />,
    );
    expect(gridClass(container)).toBe(expected);
    rerender(<ProductGridBlock products={products} isLoading heading="" showSearch={false} columns={columns} />);
    expect(gridClass(container)).toBe(expected);
  });

  test('an invalid stored column count falls back to the default grid', () => {
    const stored = JSON.parse('{"columns": 7}');
    const { container } = render(<ProductGridBlock products={products} isLoading={false} heading="" showSearch={false} columns={stored.columns} />);
    expect(gridClass(container)).toBe('grid grid-cols-2 md:grid-cols-3 gap-4 my-4');
  });

  test('4 columns shows four columns at lg', () => {
    const { container } = render(<ProductGridBlock products={products} isLoading={false} heading="" showSearch={false} columns={4} />);
    expect(gridClass(container).split(' ')).toContain('lg:grid-cols-4');
  });
});

describe('collections', () => {
  const catalog: ProductDTO[] = [
    { id: 'a', name: 'Alpha', description: null, priceAmount: 9, priceAssetCode: 'XLM', imageUrl: null, inventory: 4, lowStockThreshold: 2, featured: true, category: 'Mugs' },
    { id: 'b', name: 'Beta', description: null, priceAmount: 3, priceAssetCode: 'XLM', imageUrl: null, inventory: 4, lowStockThreshold: 2, featured: false, category: 'mugs' },
    { id: 'c', name: 'Gamma', description: null, priceAmount: 6, priceAssetCode: 'XLM', imageUrl: null, inventory: 4, lowStockThreshold: 2, featured: true, category: 'Hats' },
  ];
  const names = () => screen.getAllByTitle(/Alpha|Beta|Gamma/).map((e) => e.textContent);
  const grid = (collection?: unknown) => render(<ProductGridBlock products={catalog} isLoading={false} heading="" showSearch collection={collection} />);

  test('no settings shows everything in the original order', () => {
    grid({ heading: '', showSearch: true });
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
  test('featured, sorted and limited', () => {
    grid({ source: 'featured', sort: 'price-asc', limit: 1 });
    expect(names()).toEqual(['Gamma']);
  });
  test('a category matches case-insensitively', () => {
    grid({ source: 'category', category: 'MUGS', sort: 'name' });
    expect(names()).toEqual(['Alpha', 'Beta']);
  });
  test('a missing category shows an empty collection rather than all products', () => {
    grid({ source: 'category', category: 'Gone' });
    expect(screen.getByText('No products in this collection.')).toBeInTheDocument();
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });
  test('search narrows within the collection', async () => {
    grid({ source: 'featured' });
    await userEvent.type(screen.getByLabelText('Search products'), 'gam');
    expect(names()).toEqual(['Gamma']);
  });
  test('malformed settings fall back to the legacy behaviour', () => {
    grid({ source: 'nope', sort: 3, limit: -1 });
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});
