import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SiteHeader } from '@/components/site/SiteHeader';
import type { WalletState } from '@/components/site/WalletButton';

const KEY = 'GABCDE' + 'X'.repeat(44) + 'UVWXYZ';

const wallet = (overrides: Partial<WalletState> = {}): WalletState => ({
  isConnected: false,
  publicKey: null,
  isLoading: false,
  error: null,
  onConnect: jest.fn(),
  onDisconnect: jest.fn(),
  ...overrides,
});

test('the skip link is the first tab stop and targets #main', async () => {
  render(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} />);
  const skip = screen.getByRole('link', { name: 'Skip to content' });
  expect(skip).toHaveAttribute('href', '#main');
  await userEvent.tab();
  expect(skip).toHaveFocus();
});

test('has one banner and a Primary navigation, and a brand link to /', () => {
  render(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} />);
  expect(screen.getAllByRole('banner')).toHaveLength(1);
  expect(screen.getAllByRole('navigation', { name: 'Primary' })).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'SoroCart' })).toHaveAttribute('href', '/');
});

test('disconnected: shows the three section links', () => {
  render(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} />);
  for (const link of screen.getAllByRole('link', { name: 'How it works' })) expect(link).toHaveAttribute('href', '#how-it-works');
  for (const link of screen.getAllByRole('link', { name: 'Templates' })) expect(link).toHaveAttribute('href', '#templates');
  for (const link of screen.getAllByRole('link', { name: 'Features' })) expect(link).toHaveAttribute('href', '#features');
  expect(screen.getByRole('button', { name: 'Connect wallet' })).toBeInTheDocument();
});

test('connected: the section links and navigation are absent', () => {
  render(
    <SiteHeader wallet={wallet({ isConnected: true, publicKey: KEY })} darkMode={false} onToggleDarkMode={jest.fn()} />,
  );
  expect(screen.queryByRole('link', { name: 'How it works' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Templates' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Features' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
});

test('the dark toggle calls onToggleDarkMode and reflects aria-pressed', async () => {
  const onToggle = jest.fn();
  const { rerender } = render(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={onToggle} />);
  const toggle = screen.getByRole('button', { name: 'Toggle dark mode' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(toggle);
  expect(onToggle).toHaveBeenCalledTimes(1);
  rerender(<SiteHeader wallet={wallet()} darkMode onToggleDarkMode={onToggle} />);
  expect(screen.getByRole('button', { name: 'Toggle dark mode' })).toHaveAttribute('aria-pressed', 'true');
});

test('wide: from xl the header row spans the full width like the builder panes', () => {
  const { rerender } = render(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} />);
  const row = () => screen.getByRole('banner').firstElementChild as HTMLElement;
  expect(row()).toHaveClass('max-w-6xl');
  expect(row()).not.toHaveClass('xl:max-w-none');
  rerender(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} wide />);
  expect(row()).toHaveClass('max-w-6xl', 'xl:max-w-none', 'xl:px-6');
});

test('not ready: a same-size placeholder instead of the wallet control, and no visitor links', () => {
  const { rerender } = render(
    <SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} ready={false} />,
  );
  const banner = screen.getByRole('banner');
  expect(screen.queryByRole('button', { name: 'Connect wallet' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
  const placeholder = banner.querySelector('[data-wallet-placeholder]');
  expect(placeholder).toHaveAttribute('aria-hidden', 'true');
  expect(placeholder).toHaveClass('h-9');
  // The dark toggle and brand stay usable.
  expect(screen.getByRole('button', { name: 'Toggle dark mode' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'SoroCart' })).toBeInTheDocument();
  rerender(<SiteHeader wallet={wallet()} darkMode={false} onToggleDarkMode={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Connect wallet' })).toBeInTheDocument();
  expect(banner.querySelector('[data-wallet-placeholder]')).toBeNull();
});
