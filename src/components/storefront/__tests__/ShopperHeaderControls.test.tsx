import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShopperHeaderControls } from '@/components/storefront/ShopperHeaderControls';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';

jest.mock('@/hooks/useShopper');
jest.mock('@/hooks/useCart');
beforeEach(() => { (useCart as jest.Mock).mockReturnValue({ itemCount: 2 }); });
const hook = (over: Partial<ReturnType<typeof useShopper>> = {}) =>
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedOut', account: null, error: null, errorAction: null, isSigningIn: false, isSigningOut: false, signIn: jest.fn(), signOut: jest.fn(), ...over });
const signedIn = (over: Partial<ReturnType<typeof useShopper>> = {}) => hook({ status: 'signedIn', account: { name: 'Alexandra Shopper', email: 'alex@example.com' }, ...over });
const group = () => screen.getByRole('group', { name: 'Shopper account' });

test('while the session loads it holds the space and shows no controls', () => {
  hook({ status: 'loading' });
  render(<ShopperHeaderControls publicKey="GABC" />);
  expect(group()).toHaveAttribute('aria-busy', 'true');
  expect(within(group()).queryByRole('button')).not.toBeInTheDocument();
});

test('signed out: Sign in with Google and Cart, and no hint line', async () => {
  const signIn = jest.fn();
  hook({ signIn });
  render(<ShopperHeaderControls publicKey="GABC" />);
  expect(within(group()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/store/GABC/cart']);
  expect(screen.getByRole('link', { name: 'Cart (2)' })).toBeInTheDocument();
  expect(screen.queryByText('Sign in to check out and track your order.')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('signed in: My orders, the account button and Cart, in that order, with the panel closed', () => {
  signedIn();
  render(<ShopperHeaderControls publicKey="GABC" />);
  expect(within(group()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/store/GABC/orders', '/store/GABC/cart']);
  const account = screen.getByRole('button', { name: 'Account: Alexandra Shopper' });
  expect(account).toHaveAttribute('aria-expanded', 'false');
  expect(account).toHaveTextContent('Alexandra');
  expect(screen.queryByText('Signed in as Alexandra Shopper')).not.toBeInTheDocument();
  // The standalone My orders shows from lg; on smaller screens it is in the panel.
  expect(screen.getByRole('link', { name: 'My orders' })).toHaveClass('hidden', 'lg:inline-flex');
});

test('the account button opens a panel with who is signed in, My orders and Sign out', async () => {
  const signOut = jest.fn();
  signedIn({ signOut });
  render(<ShopperHeaderControls publicKey="GABC" />);
  const account = screen.getByRole('button', { name: 'Account: Alexandra Shopper' });
  await userEvent.click(account);
  expect(account).toHaveAttribute('aria-expanded', 'true');
  const panel = document.getElementById(account.getAttribute('aria-controls')!)!;
  expect(panel).toHaveTextContent('Signed in as Alexandra Shopper');
  expect(within(panel).getByRole('link', { name: 'My orders' })).toHaveAttribute('href', '/store/GABC/orders');
  await userEvent.click(within(panel).getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalled();
});

test('Escape closes the panel and returns focus to the account button; so does a press elsewhere', async () => {
  signedIn();
  render(<><ShopperHeaderControls publicKey="GABC" /><p>Elsewhere</p></>);
  const account = screen.getByRole('button', { name: 'Account: Alexandra Shopper' });
  await userEvent.click(account);
  await userEvent.keyboard('{Escape}');
  expect(account).toHaveAttribute('aria-expanded', 'false');
  expect(account).toHaveFocus();
  await userEvent.click(account);
  await userEvent.click(screen.getByText('Elsewhere'));
  expect(account).toHaveAttribute('aria-expanded', 'false');
});

test('tabbing out of the panel closes it', async () => {
  signedIn();
  render(<><ShopperHeaderControls publicKey="GABC" /><button type="button">After</button></>);
  await userEvent.click(screen.getByRole('button', { name: 'Account: Alexandra Shopper' }));
  await userEvent.tab(); // My orders in the panel
  await userEvent.tab(); // Sign out
  await userEvent.tab(); // Cart
  expect(screen.getByRole('button', { name: 'Account: Alexandra Shopper' })).toHaveAttribute('aria-expanded', 'true');
  await userEvent.tab(); // After: outside
  expect(screen.getByRole('button', { name: 'Account: Alexandra Shopper' })).toHaveAttribute('aria-expanded', 'false');
});

test('a name with no spaces, or only an email, still gives a short name', () => {
  signedIn({ account: { name: null, email: 'zed@example.com' } });
  render(<ShopperHeaderControls publicKey="GABC" />);
  expect(screen.getByRole('button', { name: 'Account: zed@example.com' })).toHaveTextContent('zed');
});

test('a name with markup renders as text', async () => {
  signedIn({ account: { name: '<b>x</b>', email: 'a@b.co' } });
  const { container } = render(<ShopperHeaderControls publicKey="GABC" />);
  await userEvent.click(screen.getByRole('button', { name: 'Account: <b>x</b>' }));
  expect(screen.getByText('Signed in as <b>x</b>')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
});

test('a sign-in error floats in an alert with Try again; a sign-out error shows in the open panel', async () => {
  const signIn = jest.fn();
  hook({ error: "Google sign-in didn't work. Please try again.", signIn });
  const { unmount } = render(<ShopperHeaderControls publicKey="GABC" />);
  await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
  expect(signIn).toHaveBeenCalled();
  unmount();
  signedIn({ error: "Couldn't sign you out. Please try again.", errorAction: 'signOut' });
  render(<ShopperHeaderControls publicKey="GABC" />);
  await userEvent.click(screen.getByRole('button', { name: 'Account: Alexandra Shopper' }));
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent("Couldn't sign you out. Please try again.");
  expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
});

test('while signing out the button is busy and says so', async () => {
  signedIn({ isSigningOut: true });
  render(<ShopperHeaderControls publicKey="GABC" />);
  await userEvent.click(screen.getByRole('button', { name: 'Account: Alexandra Shopper' }));
  expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
});
