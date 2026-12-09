import { render, screen, act, within } from '@testing-library/react';
import { WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import userEvent from '@testing-library/user-event';
import { WalletButton, WalletState } from '@/components/site/WalletButton';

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
  test('shows Connect wallet and calls onConnect once per click', async () => {
    const wallet = makeWallet();
    render(<WalletButton wallet={wallet} />);
    await userEvent.click(screen.getByRole('button', { name: 'Connect wallet' }));
    expect(wallet.onConnect).toHaveBeenCalledTimes(1);
  });

  test('while loading it is disabled, busy and reads Connecting...', () => {
    render(<WalletButton wallet={makeWallet({ isLoading: true })} />);
    const button = screen.getByRole('button', { name: 'Connecting...' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  test('an error appears in an alert, with no install prompt', () => {
    render(<WalletButton wallet={makeWallet({ error: 'User declined' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('User declined');
    expect(screen.queryByRole('link', { name: /Install Varial/ })).not.toBeInTheDocument();
  });

  test('no wallet found: the alert links to the Varial install page and offers a reload once installed', async () => {
    const reload = jest.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    render(<WalletButton wallet={makeWallet({ error: WALLET_NOT_FOUND })} />);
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
    render(<WalletButton wallet={connected({ error: 'old error' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('old error');
  });

  test('clicking opens copy, disconnect and wallet-switch actions', async () => {
    render(<WalletButton wallet={connected()} />);
    // aria-controls points at the menu only while it exists.
    expect(chip()).not.toHaveAttribute('aria-controls');
    await userEvent.click(chip());
    expect(chip()).toHaveAttribute('aria-expanded', 'true');
    expect(chip().getAttribute('aria-controls')).toBe(screen.getByRole('menu').id);
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy address', 'Disconnect', 'Switch wallet']);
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
    expect(screen.getByRole('menuitem', { name: 'Disconnect' })).toHaveFocus();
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

  test('Disconnect calls onDisconnect and closes', async () => {
    const wallet = connected();
    render(<WalletButton wallet={wallet} />);
    await userEvent.click(chip());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Disconnect' }));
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
