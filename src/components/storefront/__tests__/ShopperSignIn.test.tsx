import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShopperSignIn } from '@/components/storefront/ShopperSignIn';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';

jest.mock('@/hooks/useShopper');
jest.mock('@/hooks/useCart');
beforeEach(() => { (useCart as jest.Mock).mockReturnValue(null); });
const hook = (over: Partial<ReturnType<typeof useShopper>>) =>
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedOut', account: null, error: null, signIn: jest.fn(), signOut: jest.fn(), ...over });

test('renders nothing while loading', () => {
  hook({ status: 'loading' });
  const { container } = render(<ShopperSignIn publicKey="GABC" />);
  expect(container).toBeEmptyDOMElement();
});

test('signed out shows a Sign in with Google button that signs in', async () => {
  const signIn = jest.fn();
  hook({ signIn });
  render(<ShopperSignIn publicKey="GABC" />);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('signed in shows the name and a Sign out button', async () => {
  const signOut = jest.fn();
  hook({ status: 'signedIn', account: { name: 'Ann', email: 'ann@example.com' }, signOut });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as Ann')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalled();
});

test('falls back to the email when there is no name', () => {
  hook({ status: 'signedIn', account: { name: null, email: 'ann@example.com' } });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as ann@example.com')).toBeInTheDocument();
});

test('a name with markup renders as text', () => {
  hook({ status: 'signedIn', account: { name: '<b>x</b>', email: 'a@b.co' } });
  const { container } = render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByText('Signed in as <b>x</b>')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
});

test('an error shows in an alert', () => {
  hook({ error: "Google sign-in didn't work. Please try again." });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent("Google sign-in didn't work. Please try again.");
});

test('inside a cart provider it links to the cart with the item count, and without one it shows no cart link', () => {
  hook({});
  const { unmount } = render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.queryByRole('link', { name: /Cart/ })).not.toBeInTheDocument();
  unmount();
  (useCart as jest.Mock).mockReturnValue({ itemCount: 3 });
  render(<ShopperSignIn publicKey="GABC" />);
  expect(screen.getByRole('link', { name: 'Cart (3)' })).toHaveAttribute('href', '/store/GABC/cart');
});
