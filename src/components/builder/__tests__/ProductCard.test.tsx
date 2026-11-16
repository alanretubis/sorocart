import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductCard } from '@/components/builder/ProductCard';
import { ProductDTO } from '@/types/product';

const product = (o: Partial<ProductDTO> = {}): ProductDTO => ({
  id: 'p', name: 'Mug', description: null, priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 9, lowStockThreshold: 2, ...o,
});

test('a discounted product shows a text Sale badge and accessible Was/Now amounts in one asset', () => {
  render(<ProductCard product={product({ compareAtPrice: 12.5 })} />);
  expect(screen.getByText('Sale')).toBeInTheDocument();
  expect(screen.getByText('Was 12.50 XLM')).toHaveClass('sr-only');
  expect(screen.getByText('Now 10.00 XLM')).toHaveClass('sr-only');
  expect(screen.getByText('12.50')).toHaveClass('line-through');
});

test.each([[undefined], [null], [10], [9], [Infinity], [NaN]])('compare-at %p is not shown as a sale', (compareAtPrice) => {
  render(<ProductCard product={product({ compareAtPrice: compareAtPrice as number | null | undefined })} />);
  expect(screen.queryByText('Sale')).not.toBeInTheDocument();
  expect(screen.queryByText(/^Was /)).not.toBeInTheDocument();
});

test('price, stock wording and name still render', () => {
  render(<ProductCard product={product({ inventory: 0, compareAtPrice: 11 })} />);
  expect(screen.getByText('Currently unavailable')).toBeInTheDocument();
  expect(screen.getByTitle('Mug')).toBeInTheDocument();
});
