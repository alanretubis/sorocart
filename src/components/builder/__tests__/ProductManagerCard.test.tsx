import { render, screen } from '@testing-library/react';
import { ProductManager } from '@/components/builder/ProductManager';
import { ProductDTO } from '@/types/product';

const item = (id: string): ProductDTO => ({ id, name: id, description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 10, lowStockThreshold: 2 });

test('the side column shows a count and a link to the products page, not the form', () => {
  render(<ProductManager products={[item('a'), item('b')]} isLoading={false} />);
  expect(screen.getByRole('heading', { name: 'Manage Products' })).toBeInTheDocument();
  expect(screen.getByText('2 products')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open product manager' })).toHaveAttribute('href', '/products');
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
});

test('the count is singular for one, and says when there are none or products are loading', () => {
  const one = render(<ProductManager products={[item('a')]} isLoading={false} />);
  expect(screen.getByText('1 product')).toBeInTheDocument();
  one.unmount();
  const none = render(<ProductManager products={[]} isLoading={false} />);
  expect(screen.getByText('No products yet')).toBeInTheDocument();
  none.unmount();
  render(<ProductManager products={[]} isLoading />);
  expect(screen.getByText('Loading products...')).toBeInTheDocument();
});
