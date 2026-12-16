import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CartPanel } from '@/components/storefront/CartPanel';
import { useCart } from '@/hooks/useCart';

// Asks the server for exchange rates; ApproximatePrice.test.tsx covers it.
jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));

jest.mock('@/hooks/useCart');
const line = (over = {}) => ({ productId: 'p1', name: 'Mug', imageUrl: null, unitPrice: '2.50', assetCode: 'XLM', quantity: 2, available: 5, lineTotal: '5.00', ...over });
const cartOf = (over: Record<string, unknown> = {}) => ({ lines: [line()], total: '5.00', assetCode: 'XLM', itemCount: 2, issues: [], ...over });
const api = (cart: unknown, over: Record<string, unknown> = {}) => (useCart as jest.Mock).mockReturnValue({
  cart, itemCount: 0, add: jest.fn(), setQuantity: jest.fn(), refresh: jest.fn(), error: null, errorProductId: null, busyId: null, ...over,
});

test('shows a loading status until the cart arrives', () => {
  api(null);
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading your cart');
});

test('an empty cart says so and links back to the store', () => {
  api(cartOf({ lines: [], total: null, assetCode: null, itemCount: 0 }));
  render(<CartPanel handle="GABC" />);
  expect(screen.getByText('Your cart is empty.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/s/GABC');
  expect(screen.queryByRole('link', { name: 'Proceed to checkout' })).not.toBeInTheDocument();
});

test('lists lines with prices, the total with its asset, and a checkout link', () => {
  api(cartOf());
  render(<CartPanel handle="GABC" />);
  const row = screen.getByRole('listitem');
  expect(within(row).getByText('Mug')).toBeInTheDocument();
  expect(within(row).getByText('2.50 XLM each')).toBeInTheDocument();
  expect(within(row).getByText('5.00 XLM')).toBeInTheDocument();
  expect(screen.getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Proceed to checkout' })).toHaveAttribute('href', '/s/GABC/checkout');
});

test('the steppers change the quantity, the minus at 1 removes, and plus stops at the stock', async () => {
  const setQuantity = jest.fn();
  api(cartOf({ lines: [line({ quantity: 1 })] }), { setQuantity });
  const { rerender } = render(<CartPanel handle="GABC" />);
  await userEvent.click(screen.getByRole('button', { name: 'Increase quantity of Mug' }));
  expect(setQuantity).toHaveBeenLastCalledWith('p1', 2);
  await userEvent.click(screen.getByRole('button', { name: 'Decrease quantity of Mug' }));
  expect(setQuantity).toHaveBeenLastCalledWith('p1', 0);
  await userEvent.click(screen.getByRole('button', { name: 'Remove Mug' }));
  expect(setQuantity).toHaveBeenLastCalledWith('p1', 0);
  api(cartOf({ lines: [line({ quantity: 5, available: 5 })] }), { setQuantity });
  rerender(<CartPanel handle="GABC" />);
  expect(screen.getByRole('button', { name: 'Increase quantity of Mug' })).toBeDisabled();
});

test('a flagged line shows its message and checkout is withheld', () => {
  api(cartOf({ issues: [{ productId: 'p1', code: 'insufficient-stock', message: 'Only 1 of Mug left.' }] }));
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Only 1 of Mug left.');
  expect(screen.queryByRole('link', { name: 'Proceed to checkout' })).not.toBeInTheDocument();
  expect(screen.getByText('Fix the items above to continue.')).toBeInTheDocument();
});

test('a cart-wide issue (mixed currencies) is shown and blocks checkout', () => {
  api(cartOf({ total: null, assetCode: null, issues: [{ productId: null, code: 'mixed-assets', message: 'Items priced in different currencies cannot be bought together.' }] }));
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('different currencies');
  expect(screen.queryByRole('link', { name: 'Proceed to checkout' })).not.toBeInTheDocument();
});

test("a product name with markup renders as text, and the change error for a line is shown", () => {
  api(cartOf({ lines: [line({ name: '<b>Mug</b>' })] }), { error: 'Only 5 left.', errorProductId: 'p1' });
  const { container } = render(<CartPanel handle="GABC" />);
  expect(screen.getByText('<b>Mug</b>')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Only 5 left.');
});

test('an issue for a product that has no line (it was deleted) is still shown and blocks checkout', () => {
  api(cartOf({ issues: [{ productId: 'gone', code: 'missing', message: 'This product is no longer available.' }] }));
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('This product is no longer available.');
  expect(screen.queryByRole('link', { name: 'Proceed to checkout' })).not.toBeInTheDocument();
});

test('a cart whose only product was deleted shows the message instead of an empty cart', () => {
  api(cartOf({ lines: [], total: null, assetCode: null, itemCount: 0, issues: [{ productId: 'gone', code: 'missing', message: 'This product is no longer available.' }] }));
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('This product is no longer available.');
});

test('a cart that could not load says so and Try again loads it', async () => {
  const refresh = jest.fn().mockResolvedValue(undefined);
  api(null, { loadFailed: true, refresh });
  render(<CartPanel handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your cart.");
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});
