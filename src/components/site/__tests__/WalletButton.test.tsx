import { render, screen, act, waitFor, within } from '@testing-library/react';
import { WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import userEvent from '@testing-library/user-event';
import { SiteHeader } from '@/components/site/SiteHeader';
import { WalletButton, WalletState } from '@/components/site/WalletButton';

// Asks the server whether it is offered; ManagedWalletButton.test.tsx covers it.
jest.mock('@/components/site/ManagedWallet', () => ({ ManagedWallet: () => null }));
jest.mock('@/components/site/ManagedWalletButton', () => ({ ManagedWalletButton: () => null }));

const KEY = 'GABCDE' + 'X'.repeat(44) + 'UVWXYZ';

function makeWallet(overrides: Partial<WalletState> = {}): WalletState {
  return {
    isConnected: false,
    publicKey: null,
    isLoading: false,
    error: null,
    onConnect: jest.fn(),
    onDisconnect: jest.fn(),
    ...overrides,
  };
}

const connected = (overrides: Partial<WalletState> = {}) =>
  makeWallet({ isConnected: true, publicKey: KEY, ...overrides });

const chip = () => screen.getByRole('button', { name: /GABCDE…UVWXYZ/ });

afterEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('disconnected', () => {
  test('Sign in opens the three sign-in choices; Connect a wallet calls onConnect', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    const wallet = makeWallet();
    render(<WalletButton wallet={wallet} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to SoroCart' });
    expect(within(dialog).getByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Email me a code' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Connect a wallet' }));
    expect(wallet.onConnect).toHaveBeenCalledTimes(1);
  });

  test('signing in closes the sign-in dialog', async () => {
    const { rerender } = render(<WalletButton wallet={makeWallet()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    rerender(<WalletButton wallet={connected()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('while loading it is disabled, busy and reads Connecting...', () => {
    render(<WalletButton wallet={makeWallet({ isLoading: true })} />);
    const button = screen.getByRole('button', { name: 'Connecting...' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  test('an error appears in an alert, with no install prompt', () => {
    render(<SiteHeader wallet={makeWallet({ error: 'User declined' })} darkMode={false} onToggleDarkMode={jest.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('User declined');
    expect(screen.queryByRole('link', { name: /Install Varial/ })).not.toBeInTheDocument();
  });

  test('no wallet found: the alert links to the Varial install page and offers a reload once installed', async () => {
    const reload = jest.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    render(<SiteHeader wallet={makeWallet({ error: WALLET_NOT_FOUND })} darkMode={false} onToggleDarkMode={jest.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Varial wallet not found. Please install the extension.');
    const link = within(alert).getByRole('link', { name: /Install Varial/ });
    expect(link).toHaveAttribute('href', 'https://www.varialwallet.com/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('(opens in a new tab)');
    await userEvent.click(within(alert).getByRole('button', { name: "I've installed it" }));
    expect(reload).toHaveBeenCalled();
  });

  test('has a status live region that is mounted and empty', () => {
    render(<WalletButton wallet={makeWallet()} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('connected', () => {
  test('the chip shows the short address, never the full key', () => {
    render(<WalletButton wallet={connected()} />);
    expect(chip()).toHaveAttribute('aria-haspopup', 'menu');
    expect(chip()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(KEY)).not.toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('a session or logout error is visible while connected', () => {
    render(<SiteHeader wallet={connected({ error: 'old error' })} darkMode={false} onToggleDarkMode={jest.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('old error');
  });

  test('clicking opens copy, disconnect and wallet-switch actions', async () => {
    render(<WalletButton wallet={connected()} />);
    // aria-controls points at the menu only while it exists.
    expect(chip()).not.toHaveAttribute('aria-controls');
    await userEvent.click(chip());
    expect(chip()).toHaveAttribute('aria-expanded', 'true');
    expect(chip().getAttribute('aria-controls')).toBe(screen.getByRole('menu').id);
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy address', 'Sign out', 'Switch wallet']);
  });

  test('opening with the keyboard focuses the first item', async () => {
    render(<WalletButton wallet={connected()} />);
    chip().focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'Copy address' })).toHaveFocus();
  });

  test('ArrowDown on the chip opens the menu on the first item', async () => {
    render(<WalletButton wallet={connected()} />);
    chip().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Copy address' })).toHaveFocus();
  });

  test('Escape closes and refocuses the chip', async () => {
    render(<WalletButton wallet={connected()} />);
    chip().focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(chip()).toHaveFocus();
    expect(chip()).toHaveAttribute('aria-expanded', 'false');
  });

  test('clicking outside closes', async () => {
    render(
      <div>
        <button>elsewhere</button>
        <WalletButton wallet={connected()} />
      </div>,
    );
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('Tab out closes', async () => {
    render(
      <div>
        <WalletButton wallet={connected()} />
        <button>after</button>
      </div>,
    );
    chip().focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('ArrowDown and ArrowUp wrap; Home and End jump', async () => {
    render(<WalletButton wallet={connected()} />);
    screen.getByRole('button').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Copy address' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Switch wallet' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Copy address' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Switch wallet' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Copy address' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Switch wallet' })).toHaveFocus();
  });

  test('Sign out calls onDisconnect and closes', async () => {
    const wallet = connected();
    render(<WalletButton wallet={wallet} />);
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(wallet.onDisconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('Copy address writes the full key and announces success', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<WalletButton wallet={connected()} />);
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy address' }));
    expect(writeText).toHaveBeenCalledWith(KEY);
    expect(await screen.findByText('Address copied')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Address copied');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  test('a rejected clipboard announces Could not copy', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<WalletButton wallet={connected()} />);
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy address' }));
    expect(await screen.findByText('Could not copy')).toBeInTheDocument();
  });

  test('a missing clipboard announces Could not copy and does not throw', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    render(<WalletButton wallet={connected()} />);
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy address' }));
    expect(await screen.findByText('Could not copy')).toBeInTheDocument();
  });

  test('the announcement clears after a few seconds', async () => {
    jest.useFakeTimers();
    try {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: jest.fn().mockResolvedValue(undefined) },
        configurable: true,
      });
      render(<WalletButton wallet={connected()} />);
      await user.click(chip());
      await user.click(screen.getByRole('menuitem', { name: 'Copy address' }));
      expect(await screen.findByText('Address copied')).toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(3500);
      });
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('account without a wallet', () => {
  const account = { id: 'a1', email: 'owner@example.com', wallet: null, method: 'EMAIL' as const, google: false };
  const signedIn = (overrides: Partial<WalletState> = {}) => makeWallet({ isConnected: true, publicKey: null, account, ...overrides });

  test('the chip shows the email; the menu has account settings and sign-out, no copy or wallet switch', async () => {
    render(<WalletButton wallet={signedIn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'owner@example.com' }));
    expect(screen.getByRole('menu', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Account settings', 'Sign out']);
  });

  test('Account settings opens the settings dialog with the Email, Google and Wallet rows', async () => {
    render(<WalletButton wallet={signedIn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'owner@example.com' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Account settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Account settings' });
    for (const name of ['Email', 'Google', 'Wallet']) expect(within(dialog).getByRole('group', { name })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Connect wallet' })).toBeInTheDocument();
  });

  test('an expired session without a wallet offers no wallet verification', async () => {
    render(<WalletButton wallet={signedIn({ needsVerification: true })} />);
    await userEvent.click(screen.getByRole('button', { name: 'owner@example.com' }));
    expect(screen.queryByRole('menuitem', { name: 'Verify wallet' })).not.toBeInTheDocument();
  });

  test('an email session with a linked wallet shows the address but no wallet switch', async () => {
    render(<WalletButton wallet={signedIn({ publicKey: KEY, account: { ...account, wallet: KEY } })} />);
    await userEvent.click(chip());
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy address', 'Account settings', 'Sign out']);
  });

  const sendsCodes = () => { global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })) as unknown as typeof fetch; };
  const openMenuItem = async (chipName: string | RegExp, item: string) => {
    await userEvent.click(screen.getByRole('button', { name: chipName }));
    await userEvent.click(screen.getByRole('menuitem', { name: item }));
  };

  test('an expired email session signs in again in place, by a code to the same email', async () => {
    sendsCodes();
    const onSignedIn = jest.fn().mockResolvedValue({});
    render(<WalletButton wallet={signedIn({ needsVerification: true, onSignedIn })} />);
    await openMenuItem('owner@example.com', 'Sign in again');
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    expect(dialog).toHaveTextContent('Your edits stay on screen.');
    expect(within(dialog).queryByRole('link', { name: 'Continue with Google' })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await within(dialog).findByLabelText('Enter the 8-digit code we emailed to owner@example.com'), '12345678');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'owner@example.com' })).toHaveFocus();
  });

  test('when the session cannot be read after signing in again, the dialog stays open and reads it again', async () => {
    sendsCodes();
    const onSignedIn = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({});
    render(<WalletButton wallet={signedIn({ needsVerification: true, onSignedIn })} />);
    await openMenuItem('owner@example.com', 'Sign in again');
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await within(dialog).findByLabelText(/Enter the 8-digit code/), '12345678');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Your code was accepted, but we couldn't check your session.");
    const retry = within(dialog).getByRole('button', { name: 'Try again' });
    expect(retry).toHaveFocus();
    const sent = (global.fetch as jest.Mock).mock.calls.length;
    await userEvent.click(retry);
    expect(dialog).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSignedIn).toHaveBeenCalledTimes(3);
    // The code was used once: only the session read is repeated.
    expect(global.fetch).toHaveBeenCalledTimes(sent);
  });

  test('a Google account without an email continues with Google, warned that unsaved changes are lost', async () => {
    render(<WalletButton wallet={signedIn({ needsVerification: true, account: { ...account, email: null, method: 'GOOGLE', google: true } })} />);
    await openMenuItem('Account', 'Sign in again');
    const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
    expect(dialog).toHaveTextContent("Changes you haven't saved will be lost when you continue with Google.");
    expect(within(dialog).getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=sign-in');
    expect(within(dialog).queryByRole('button', { name: 'Email me a code' })).not.toBeInTheDocument();
  });

  test('an expired email session with a wallet offers both ways; a wallet session only verification', async () => {
    const { rerender } = render(<WalletButton wallet={signedIn({ needsVerification: true, publicKey: KEY, account: { ...account, wallet: KEY } })} />);
    await userEvent.click(chip());
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy address', 'Account settings', 'Sign in again', 'Sign out', 'Verify wallet']);
    rerender(<WalletButton wallet={signedIn({ needsVerification: true, publicKey: KEY, account: { ...account, email: null, wallet: KEY, method: 'WALLET' } })} />);
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy address', 'Account settings', 'Sign out', 'Verify wallet']);
  });

  test('closing Account settings returns focus to the account button', async () => {
    render(<WalletButton wallet={signedIn()} />);
    await openMenuItem('owner@example.com', 'Account settings');
    await screen.findByRole('dialog', { name: 'Account settings' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'owner@example.com' })).toHaveFocus();
  });

  test('closing the sign-in dialog returns focus to Sign in; after signing in, to the account button', async () => {
    const { rerender } = render(<WalletButton wallet={makeWallet()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('dialog', { name: 'Sign in to SoroCart' });
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('dialog', { name: 'Sign in to SoroCart' });
    rerender(<WalletButton wallet={signedIn()} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'owner@example.com' })).toHaveFocus());
  });

  test('signing out later does not open the sign-in dialog again', async () => {
    const { rerender } = render(<WalletButton wallet={makeWallet()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('dialog');
    rerender(<WalletButton wallet={signedIn()} />);
    rerender(<WalletButton wallet={makeWallet()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
