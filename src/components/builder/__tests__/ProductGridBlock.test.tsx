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
