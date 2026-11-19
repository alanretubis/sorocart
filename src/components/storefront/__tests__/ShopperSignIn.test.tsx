import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShopperSignIn } from '@/components/storefront/ShopperSignIn';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';

jest.mock('@/hooks/useShopper');
jest.mock('@/hooks/useCart');
let fetchMock: jest.Mock;
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
beforeEach(() => {
  (useCart as jest.Mock).mockReturnValue(null);
  fetchMock = jest.fn(() => json(200, { alert: false }));
  global.fetch = fetchMock;
});
const hook = (over: Partial<ReturnType<typeof useShopper>>) =>
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedOut', account: null, error: null, errorAction: null, isSigningIn: false, isSigningOut: false, signIn: jest.fn(), signOut: jest.fn(), ...over });

test('renders nothing while loading', () => {
  hook({ status: 'loading' });
  const { container } = render(<ShopperSignIn publicKey="GABC" />);
  expect(container).toBeEmptyDOMElement();
});

test('signed out shows the Google button, says why to sign in, and signs in on click', async () => {
  const signIn = jest.fn();
  hook({ signIn });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Sign in to check out and track your order.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('while the redirect to Google is under way the button is busy and cannot be pressed again', () => {
  hook({ isSigningIn: true });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('button', { name: 'Redirecting to Google…' })).toBeDisabled();
});

test('signed in shows an initial avatar, the name and a Sign out button, and no sign-in hint', async () => {
  const signOut = jest.fn();
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' }, signOut });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as Ann')).toBeInTheDocument();
  expect(screen.getByText('A')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.queryByText('Sign in to check out and track your order.')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Sign in with Google/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalled();
});

test('falls back to the email, and its initial, when there is no name', () => {
  hook({ status: 'signedIn', account: { name: null, email: 'zed@example.com' } });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as zed@example.com')).toBeInTheDocument();
  expect(screen.getByText('Z')).toBeInTheDocument();
});

test('a name with markup renders as text, and the avatar shows its first character as text', () => {
  hook({ status: 'signedIn', account: { name: '<b>x</b>', email: 'a@b.co' } });
  const { container } = render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as <b>x</b>')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
});

test('an error shows in an alert with a Try again button that starts sign-in again', async () => {
  const signIn = jest.fn();
  hook({ error: "Google sign-in didn't work. Please try again.", signIn });
  render(<ShopperSignIn publicKey="GABC" />);
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent("Google sign-in didn't work. Please try again.");
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(signIn).toHaveBeenCalled();
});

test('inside a cart provider the cart link keeps its name, has a hidden icon, and shows for signed-in and signed-out shoppers', () => {
  (useCart as jest.Mock).mockReturnValue({ itemCount: 3 });
  hook({});
  const { unmount } = render(<ShopperSignIn publicKey="GABC" />);
  const link = screen.getByRole('link', { name: 'Cart (3)' });
  expect(link).toHaveAttribute('href', '/store/GABC/cart');
  expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  unmount();
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' } });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('link', { name: 'Cart (3)' })).toBeInTheDocument();
});

test('without a cart provider there is no cart link', () => {
  hook({});
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.queryByRole('link', { name: /Cart/ })).not.toBeInTheDocument();
});

test('the cart link shows the count as a badge only when there is something in the cart, and keeps its full name', () => {
  (useCart as jest.Mock).mockReturnValue({ itemCount: 0 });
  hook({});
  const { unmount } = render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('link', { name: 'Cart (0)' })).toBeInTheDocument();
  expect(screen.queryByTestId('cart-badge')).not.toBeInTheDocument();
  unmount();
  (useCart as jest.Mock).mockReturnValue({ itemCount: 12 });
  render(<ShopperSignIn publicKey="GABC" />);
  const link = screen.getByRole('link', { name: 'Cart (12)' });
  expect(within(link).getByTestId('cart-badge')).toHaveTextContent('12');
  expect(within(link).getByTestId('cart-badge')).toHaveAttribute('aria-hidden', 'true');
});

test('Sign out has a hidden icon, and while signing out it is disabled and says so', () => {
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' } });
  const { unmount } = render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('button', { name: 'Sign out' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  unmount();
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' }, isSigningOut: true });
  render(<ShopperSignIn publicKey="GABC" />);
  const busy = screen.getByRole('button', { name: 'Signing out…' });
  expect(busy).toBeDisabled();
  expect(busy).toHaveAttribute('aria-busy', 'true');
});

test('a failed sign-out shows its message without a sign-in Try again button, and Sign out stays available to retry', async () => {
  const signIn = jest.fn();
  const signOut = jest.fn();
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' }, error: "Couldn't sign you out. Please try again.", errorAction: 'signOut', signIn, signOut });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't sign you out. Please try again.");
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalled();
  expect(signIn).not.toHaveBeenCalled();
});

test('signed in has a My orders link to the order list, with a hidden icon; signed out does not', () => {
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' } });
  const { unmount } = render(<ShopperSignIn publicKey="GABC" />);
  const link = screen.getByRole('link', { name: 'My orders' });
  expect(link).toHaveAttribute('href', '/store/GABC/orders');
  expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  unmount();
  hook({});
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.queryByRole('link', { name: 'My orders' })).not.toBeInTheDocument();
});

test('My orders sits before Cart', () => {
  (useCart as jest.Mock).mockReturnValue({ itemCount: 1 });
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' } });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/store/GABC/orders', '/store/GABC/cart']);
});

test('a store reply waiting shows a dot on My orders and puts "(new reply)" in its name', async () => {
  fetchMock.mockImplementation(() => json(200, { alert: true }));
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' } });
  render(<ShopperSignIn publicKey="GABC" />);
  const link = await screen.findByRole('link', { name: 'My orders (new reply)' });
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/issues?store=GABC');
  expect(link.querySelector('[data-testid="issue-dot"]')).toHaveAttribute('aria-hidden', 'true');
});

test('with nothing new My orders has no dot', async () => {
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' } });
  const { container } = render(<ShopperSignIn publicKey="GABC" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.getByRole('link', { name: 'My orders' })).toBeInTheDocument();
  expect(container.querySelector('[data-testid="issue-dot"]')).toBeNull();
});
