import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { useCart } from '@/hooks/useCart';
import { useShopper } from '@/hooks/useShopper';
import { goTo } from '@/lib/navigate';

// Asks the server for exchange rates; ApproximatePrice.test.tsx covers it.
jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));

jest.mock('@/hooks/useCart');
jest.mock('@/hooks/useShopper');
jest.mock('@/lib/navigate', () => ({ goTo: jest.fn() }));
// The real map needs Leaflet and a browser; this stand-in drops a pin at a known spot.
jest.mock('@/components/map/LocationPicker', () => ({
  LocationPicker: ({ onChange, autoFocus }: { onChange: (p: { lat: number; lng: number }) => void; autoFocus?: boolean }) => (
    <button type="button" data-autofocus={autoFocus ? 'yes' : 'no'} onClick={() => onChange({ lat: 1, lng: 2 })}>fake pick</button>
  ),
}));
const cart = (over: Record<string, unknown> = {}) => ({
  lines: [{ productId: 'p1', name: 'Mug', imageUrl: null, unitPrice: '2.50', assetCode: 'XLM', quantity: 2, available: 5, lineTotal: '5.00' }],
  total: '5.00', assetCode: 'XLM', itemCount: 2, issues: [], ...over,
});
const refreshMock = jest.fn();
const recheck = jest.fn();
const setup = (opts: { loadFailed?: boolean; cart?: unknown; shopper?: Record<string, unknown> } = {}) => {
  (useCart as jest.Mock).mockReturnValue({ cart: opts.cart === undefined ? cart() : opts.cart, itemCount: 2, refresh: refreshMock, error: null, busyId: null, loadFailed: opts.loadFailed ?? false });
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' }, error: null, signIn: jest.fn(), signOut: jest.fn(), recheck, expired: false, ...opts.shopper });
};
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { refreshMock.mockReset().mockResolvedValue(undefined); recheck.mockReset(); fetchMock = jest.fn(); global.fetch = fetchMock; (goTo as jest.Mock).mockReset(); });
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
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByText('Sign in to check out.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
  expect(screen.getByText('We use your Google account so your cart follows you to any device.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('an empty cart has nothing to check out and links back', () => {
  setup({ cart: cart({ lines: [], total: null, itemCount: 0 }) });
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByText('Your cart is empty.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Delivery address')).not.toBeInTheDocument();
});

test('shows the order summary, prefills name and email, and has labelled fields', () => {
  setup();
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(screen.getByLabelText('Name')).toHaveValue('Ann');
  expect(screen.getByLabelText('Email')).toHaveValue('ann@example.com');
  expect(screen.getByLabelText('Phone')).toBeInTheDocument();
  expect(screen.getByLabelText('Delivery address')).toBeInTheDocument();
});

test('invalid fields show inline errors and nothing is sent', async () => {
  setup();
  render(<CheckoutForm handle="GABC" />);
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
  render(<CheckoutForm handle="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/checkout', expect.objectContaining({ method: 'POST' }));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    store: 'GABC', name: 'Ann', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City', location: null,
  });
  expect(goTo).toHaveBeenCalledWith('/s/GABC/order/7');
});

test('a 409 shows the changed items and a link back to the cart, and does not navigate', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(409, { error: 'Some items in your cart changed. Review your cart and try again.', issues: [{ productId: 'p1', code: 'insufficient-stock', message: 'Only 1 of Mug left.' }] }));
  render(<CheckoutForm handle="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Some items in your cart changed');
  expect(screen.getByText('Only 1 of Mug left.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Review your cart' })).toHaveAttribute('href', '/s/GABC/cart');
  expect(goTo).not.toHaveBeenCalled();
});

test('a server 400 shows its message and the button is usable again', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(400, { error: 'Enter a valid email address.' }));
  render(<CheckoutForm handle="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
  expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled();
});

test('while the redirect to Google is under way the sign-in button is busy', () => {
  setup({ shopper: { status: 'signedOut', account: null, isSigningIn: true } });
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByRole('button', { name: 'Redirecting to Google…' })).toBeDisabled();
});

describe('delivery pin', () => {
  const pick = () => userEvent.click(screen.getByRole('button', { name: 'fake pick' }));
  test('starts closed: an optional Add a map pin button with its hint, and no map loaded', () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    expect(screen.getByRole('button', { name: 'Add a map pin (optional)' })).toHaveTextContent('📍 Add a map pin (optional)');
    expect(screen.getByText('Helps the store find you.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'fake pick' })).not.toBeInTheDocument();
  });

  test('opening shows the map; a pin shows Pin added; Done closes it with Change and Remove', async () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await pick();
    expect(screen.getByText('✓ Pin added')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('button', { name: 'fake pick' })).not.toBeInTheDocument();
    expect(screen.getByText('✓ Pin added')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('button', { name: 'fake pick' })).toBeInTheDocument();
  });

  test('Remove clears the pin and closes the map', async () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await pick();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('✓ Pin added')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'fake pick' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a map pin (optional)' })).toBeInTheDocument();
  });

  test('closing the map without a pin (Cancel) sends no pin', async () => {
    setup();
    fetchMock.mockImplementationOnce(() => json(201, { number: 7 }));
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).location).toBeNull();
  });

  test('the pin is sent with the order', async () => {
    setup();
    fetchMock.mockImplementationOnce(() => json(201, { number: 7 }));
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await pick();
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).location).toEqual({ lat: 1, lng: 2 });
  });

  test.each([[400, { error: 'Enter a valid email address.' }], [409, { error: 'Some items in your cart changed. Review your cart and try again.', issues: [] }]])(
    'a %s reply keeps the pin, and the retry sends it again', async (status, body) => {
      setup();
      fetchMock.mockImplementationOnce(() => json(status, body)).mockImplementationOnce(() => json(201, { number: 8 }));
      render(<CheckoutForm handle="GABC" />);
      await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
      await pick();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await fill();
      await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('✓ Pin added')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).location).toEqual({ lat: 1, lng: 2 });
    });
});

test('the order summary is its own labelled region beside the form', () => {
  setup();
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByRole('complementary', { name: 'Your order' })).toHaveTextContent('Total: 5.00 XLM');
});

describe('keyboard focus in the pin block', () => {
  const pick = () => userEvent.click(screen.getByRole('button', { name: 'fake pick' }));
  test('opening the map asks it to take focus', async () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    expect(screen.getByRole('button', { name: 'fake pick' })).toHaveAttribute('data-autofocus', 'yes');
  });
  test('Cancel returns focus to Add a map pin', async () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Add a map pin (optional)' })).toHaveFocus();
  });
  test('Done moves focus to Change; Remove (open or closed) moves it to Add a map pin', async () => {
    setup();
    render(<CheckoutForm handle="GABC" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await pick();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Change' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByRole('button', { name: 'Add a map pin (optional)' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Add a map pin (optional)' }));
    await pick();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByRole('button', { name: 'Add a map pin (optional)' })).toHaveFocus();
  });
});

describe('discount code', () => {
  const discounted = { code: 'SUMMER10', subtotal: '36.50', discount: '3.65', total: '32.85', assetCode: 'XLM' };
  const bigCart = () => cart({ total: '36.50', lines: [{ productId: 'p1', name: 'Mug', imageUrl: null, unitPrice: '36.50', assetCode: 'XLM', quantity: 1, available: 5, lineTotal: '36.50' }] });
  const applyCode = async () => {
    fetchMock.mockImplementationOnce(() => json(200, discounted));
    await userEvent.type(screen.getByLabelText('Discount code'), 'summer10');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByText('Discount (SUMMER10)');
  };

  test('an applied code shows the subtotal, the discount and the lower total, and is sent with the order', async () => {
    setup({ cart: bigCart() });
    render(<CheckoutForm handle="GABC" />);
    expect(screen.queryByText(/^Subtotal/)).not.toBeInTheDocument();
    await applyCode();
    const summary = screen.getByRole('complementary', { name: 'Your order' });
    expect(summary).toHaveTextContent('Subtotal 36.50 XLM');
    expect(summary).toHaveTextContent('Discount (SUMMER10)');
    expect(summary).toHaveTextContent('−3.65 XLM');
    expect(screen.getByText('Total: 32.85 XLM')).toBeInTheDocument();
    fetchMock.mockImplementationOnce(() => json(201, { number: 9 }));
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(expect.objectContaining({ discountCode: 'SUMMER10' }));
  });

  test('Enter in the code field applies it and does not place the order', async () => {
    setup({ cart: bigCart() });
    render(<CheckoutForm handle="GABC" />);
    fetchMock.mockImplementationOnce(() => json(200, discounted));
    await userEvent.type(screen.getByLabelText('Discount code'), 'SUMMER10{Enter}');
    await screen.findByText('Discount (SUMMER10)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/shopper/discount');
  });

  test('without a code the order is sent without discountCode', async () => {
    setup({ cart: bigCart() });
    fetchMock.mockImplementationOnce(() => json(201, { number: 9 }));
    render(<CheckoutForm handle="GABC" />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('discountCode');
  });

  test('a refused code drops it, shows the message and the full total, and keeps the contact fields', async () => {
    setup({ cart: bigCart() });
    render(<CheckoutForm handle="GABC" />);
    await applyCode();
    fetchMock.mockImplementationOnce(() => json(409, { error: 'That code has expired.', discount: 'expired' }));
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('That code has expired.')).toBeInTheDocument();
    expect(screen.queryByText('Discount (SUMMER10)')).not.toBeInTheDocument();
    expect(screen.getByText('Total: 36.50 XLM')).toBeInTheDocument();
    expect(screen.getByLabelText('Phone')).toHaveValue('+63 917 123 4567');
    expect(screen.getByLabelText('Delivery address')).toHaveValue('12 Mango St, Cebu City');
    expect(screen.queryByRole('link', { name: 'Review your cart' })).not.toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  test('a cart change drops the applied code and says to apply it again', async () => {
    setup({ cart: bigCart() });
    const { rerender } = render(<CheckoutForm handle="GABC" />);
    await applyCode();
    setup({ cart: cart({ total: '40.00' }) });
    rerender(<CheckoutForm handle="GABC" />);
    expect(await screen.findByText('Your cart changed. Apply your code again.')).toBeInTheDocument();
    expect(screen.queryByText('Discount (SUMMER10)')).not.toBeInTheDocument();
    expect(screen.getByText('Total: 40.00 XLM')).toBeInTheDocument();
  });
});

test('the order summary reassures that problems can be raised from the order page', () => {
  setup();
  render(<CheckoutForm handle="GABC" />);
  expect(within(screen.getByRole('complementary', { name: 'Your order' })).getByText('Problems with an order? You can raise them from your order page.')).toBeInTheDocument();
});

test('a cart that could not load offers Try again instead of loading for ever', async () => {
  setup({ cart: null, loadFailed: true });
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your cart.");
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refreshMock).toHaveBeenCalled();
});

test('a signed-out shopper can sign in even when the cart has not loaded', () => {
  setup({ cart: null, loadFailed: true, shopper: { status: 'signedOut', account: null } });
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByText('Sign in to check out.')).toBeInTheDocument();
});

test('an order refused because the session ended re-checks the session', async () => {
  setup();
  fetchMock.mockImplementationOnce(() => json(401, { error: 'Sign in to check out.' }));
  render(<CheckoutForm handle="GABC" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  expect(recheck).toHaveBeenCalledTimes(1);
});

test('after the session ends, checkout explains it and what to do', () => {
  setup({ shopper: { status: 'signedOut', account: null, expired: true } });
  render(<CheckoutForm handle="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Your session ended, so no order was placed. Sign in again, then enter your details. Your cart is saved.');
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
});
