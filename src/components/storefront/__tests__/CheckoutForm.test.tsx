import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { useCart } from '@/hooks/useCart';
import { useShopper } from '@/hooks/useShopper';
import { goTo } from '@/lib/navigate';

jest.mock('@/hooks/useCart');
jest.mock('@/hooks/useShopper');
jest.mock('@/lib/navigate', () => ({ goTo: jest.fn() }));
const cart = (over: Record<string, unknown> = {}) => ({
  lines: [{ productId: 'p1', name: 'Mug', imageUrl: null, unitPrice: '2.50', assetCode: 'XLM', quantity: 2, available: 5, lineTotal: '5.00' }],
  total: '5.00', assetCode: 'XLM', itemCount: 2, issues: [], ...over,
});
const setup = (opts: { cart?: unknown; shopper?: Record<string, unknown> } = {}) => {
  (useCart as jest.Mock).mockReturnValue({ cart: opts.cart === undefined ? cart() : opts.cart, itemCount: 2, refresh: jest.fn(), error: null, busyId: null });
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' }, error: null, signIn: jest.fn(), signOut: jest.fn(), ...opts.shopper });
};
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; (goTo as jest.Mock).mockReset(); });
const fill = async (over: Record<string, string> = {}) => {
  const v = { phone: '+63 917 123 4567', address: '12 Mango St, Cebu City', ...over };
  await userEvent.clear(screen.getByLabelText('Phone'));
  await userEvent.type(screen.getByLabelText('Phone'), v.phone);
  await userEvent.clear(screen.getByLabelText('Delivery address'));
  await userEvent.type(screen.getByLabelText('Delivery address'), v.address);
};

test('a signed-out shopper is asked to sign in and no form is shown', async () => {
  const signIn = jest.fn();
  setup({ shopper: { status: 'signedOut', account: null, signIn } });
  render(<CheckoutForm publicKey="GABC" />);
  expect(screen.getByText('Sign in to check out.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
  expect(screen.getByText('We use your Google account so your cart follows you to any device.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('an empty cart has nothing to check out and links back', () => {
  setup({ cart: cart({ lines: [], total: null, itemCount: 0 }) });
  render(<CheckoutForm publicKey="GABC" />);
  expect(screen.getByText('Your cart is empty.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
});

test('shows the order summary, prefills name and email, and has labelled fields', () => {
  setup();
  render(<CheckoutForm publicKey="GABC" />);
  expect(screen.getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toHaveValue('Ann');
  expect(screen.getByLabelText('Email')).toHaveValue('ann@example.com');
  expect(screen.getByLabelText('Phone')).toBeInTheDocument();
  expect(screen.getByLabelText('Delivery address')).toBeInTheDocument();
});

test('invalid fields show inline errors and nothing is sent', async () => {
  setup();
  render(<CheckoutForm publicKey="GABC" />);
  await userEvent.clear(screen.getByLabelText('Name'));
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(screen.getByText('Enter your name.')).toBeInTheDocument();
  expect(screen.getByText('Enter a valid phone number.')).toBeInTheDocument();
  expect(screen.getByText('Enter your delivery address.')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('a valid form posts the details and goes to the order page', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(201, { number: 7 }));
  render(<CheckoutForm publicKey="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/checkout', expect.objectContaining({ method: 'POST' }));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    store: 'GABC', name: 'Ann', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City',
  });
  expect(goTo).toHaveBeenCalledWith('/store/GABC/order/7');
});

test('a 409 shows the changed items and a link back to the cart, and does not navigate', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(409, { error: 'Some items in your cart changed. Review your cart and try again.', issues: [{ productId: 'p1', code: 'insufficient-stock', message: 'Only 1 of Mug left.' }] }));
  render(<CheckoutForm publicKey="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Some items in your cart changed');
  expect(screen.getByText('Only 1 of Mug left.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Review your cart' })).toHaveAttribute('href', '/store/GABC/cart');
  expect(goTo).not.toHaveBeenCalled();
});

test('a server 400 shows its message and the button is usable again', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(400, { error: 'Enter a valid email address.' }));
  render(<CheckoutForm publicKey="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
  expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled();
});

test('while the redirect to Google is under way the sign-in button is busy', () => {
  setup({ shopper: { status: 'signedOut', account: null, isSigningIn: true } });
  render(<CheckoutForm publicKey="GABC" />);
  expect(screen.getByRole('button', { name: 'Redirecting to Google…' })).toBeDisabled();
});
