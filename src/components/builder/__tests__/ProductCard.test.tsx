import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProductCard } from '@/components/builder/ProductCard';
import userEvent from '@testing-library/user-event';
import { ProductDTO } from '@/types/product';
import { useCart } from '@/hooks/useCart';

// Asks the server for exchange rates; ApproximatePrice.test.tsx covers it.
jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));

jest.mock('@/hooks/useCart');
const cartApi = (over: Record<string, unknown> = {}) => ({ cart: null, itemCount: 0, add: jest.fn(), setQuantity: jest.fn(), refresh: jest.fn(), error: null, busyId: null, ...over });
beforeEach(() => { (useCart as jest.Mock).mockReturnValue(null); });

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

describe('Add to cart', () => {
  test('is not shown outside a cart provider (builder canvas, owner preview)', () => {
    render(<ProductCard product={product()} />);
    expect(screen.queryByRole('button', { name: /Add to cart/ })).not.toBeInTheDocument();
  });
  test('is shown inside a provider for an in-stock product and adds it', async () => {
    const add = jest.fn();
    (useCart as jest.Mock).mockReturnValue(cartApi({ add }));
    render(<ProductCard product={product({ id: 'p9' })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add to cart: Mug' }));
    expect(add).toHaveBeenCalledWith('p9');
  });
  test('is not shown for an out-of-stock product', () => {
    (useCart as jest.Mock).mockReturnValue(cartApi());
    render(<ProductCard product={product({ inventory: 0 })} />);
    expect(screen.queryByRole('button', { name: /to cart/ })).not.toBeInTheDocument();
  });
  test('is disabled while this product is being added, and shows an error in an alert', () => {
    (useCart as jest.Mock).mockReturnValue(cartApi({ busyId: 'p', error: 'Only 9 left.', errorProductId: 'p' }));
    render(<ProductCard product={product()} />);
    expect(screen.getByRole('button', { name: 'Add to cart: Mug' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Only 9 left.');
  });
  test('an error about another product is not shown on this card', () => {
    (useCart as jest.Mock).mockReturnValue(cartApi({ busyId: null, error: 'Only 9 left.', errorProductId: 'other' }));
    render(<ProductCard product={product()} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
