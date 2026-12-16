import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LandingPage } from '@/components/site/LandingPage';
import type { WalletState } from '@/components/site/WalletButton';
import { STORE_TEMPLATES } from '@/lib/templates';

// It asks the server whether plans are on; PricingLink.test.tsx covers it.
jest.mock('@/components/site/PricingLink', () => ({ PricingLink: () => null }));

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

const showcased = STORE_TEMPLATES.filter((t) => t.id !== 'blank');

test('the root carries data-landing', () => {
  const { container } = render(<LandingPage wallet={makeWallet()} />);
  expect(container.firstElementChild).toHaveAttribute('data-landing');
});

test('one h1, then the section headings in order with their anchor ids', () => {
  render(<LandingPage wallet={makeWallet()} />);
  const h1s = screen.getAllByRole('heading', { level: 1 });
  expect(h1s).toHaveLength(1);
  expect(h1s[0]).toHaveTextContent('Build your own online store in minutes');

  const h2s = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(h2s).toEqual([
    'How it works',
    'Start from a template',
    'Everything you need',
    'New to wallets?',
    'Ready to open your store?',
  ]);

  const sectionOf = (name: string) => screen.getByRole('heading', { level: 2, name }).closest('section');
  expect(sectionOf('How it works')).toHaveAttribute('id', 'how-it-works');
  expect(sectionOf('Start from a template')).toHaveAttribute('id', 'templates');
  expect(sectionOf('Everything you need')).toHaveAttribute('id', 'features');
});

test('the secondary link points at How it works', () => {
  render(<LandingPage wallet={makeWallet()} />);
  expect(screen.getByRole('link', { name: 'See how it works' })).toHaveAttribute('href', '#how-it-works');
});

test('the hero offers the three sign-in choices; the closing band links to them', async () => {
  const wallet = makeWallet();
  render(<LandingPage wallet={wallet} />);
  const choices = document.getElementById('sign-in')!;
  expect(within(choices).getByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=sign-in');
  expect(within(choices).getByRole('button', { name: 'Email me a code' })).toBeInTheDocument();
  await userEvent.click(within(choices).getByRole('button', { name: 'Connect a wallet' }));
  expect(wallet.onConnect).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute('href', '#sign-in');
});

test('while a wallet connects its button is disabled and busy', () => {
  render(<LandingPage wallet={makeWallet({ isLoading: true })} />);
  const button = screen.getByRole('button', { name: 'Connecting...' });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
});

test('an error is announced once, in the hero', () => {
  const { container } = render(<LandingPage wallet={makeWallet({ error: 'Freighter wallet not found.' })} />);
  const alerts = screen.getAllByRole('alert');
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toHaveTextContent('Freighter wallet not found.');
  expect(container.querySelector('[data-cta]')).toContainElement(alerts[0]);
});

test('a code accepted in the hero reads the new session', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })) as unknown as typeof fetch;
  const onSignedIn = jest.fn();
  render(<LandingPage wallet={makeWallet({ onSignedIn })} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText('Enter the 8-digit code we emailed to owner@example.com'), '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(onSignedIn).toHaveBeenCalled();
});

test('no alert without an error', () => {
  render(<LandingPage wallet={makeWallet()} />);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('the template list shows every template except Blank, with decorative thumbnails', () => {
  render(<LandingPage wallet={makeWallet()} />);
  const section = screen.getByRole('heading', { level: 2, name: 'Start from a template' }).closest('section')!;
  const list = within(section).getByRole('list');
  const items = within(list).getAllByRole('listitem');
  expect(items).toHaveLength(showcased.length);
  expect(within(section).queryByText('Blank')).toBeNull();
  for (const t of showcased) {
    expect(within(section).getByRole('heading', { level: 3, name: t.name })).toBeInTheDocument();
    expect(within(section).getByText(t.description)).toBeInTheDocument();
  }
  const imgs = section.querySelectorAll('img');
  expect(imgs.length).toBe(showcased.filter((t) => t.thumbnail).length);
  imgs.forEach((img) => {
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('loading', 'lazy');
  });
});

test('the three steps are an ordered list of three items', () => {
  render(<LandingPage wallet={makeWallet()} />);
  const section = document.getElementById('how-it-works')!;
  const ol = section.querySelector('ol');
  expect(ol).not.toBeNull();
  const items = within(ol as HTMLElement).getAllByRole('listitem');
  expect(items).toHaveLength(3);
  expect(items[0]).toHaveTextContent('Sign in');
  expect(items[1]).toHaveTextContent('Choose a template and make it yours');
  expect(items[2]).toHaveTextContent('Publish and share your store');
});

test('six feature cards with h3 titles', () => {
  render(<LandingPage wallet={makeWallet()} />);
  const section = document.getElementById('features')!;
  expect(within(section).getAllByRole('heading', { level: 3 })).toHaveLength(6);
});

test('the Varial link opens the wallet\'s install page in a new tab and says so', () => {
  render(<LandingPage wallet={makeWallet()} />);
  const link = screen.getByRole('link', { name: /Get the Varial extension/ });
  expect(link).toHaveAttribute('href', 'https://www.varialwallet.com/');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link).toHaveAccessibleName(/\(opens in a new tab\)/);
});

test('the copy claims no payments or orders, which the product does not take', () => {
  const { container } = render(<LandingPage wallet={makeWallet({ error: 'Freighter wallet not found.' })} />);
  const text = container.textContent ?? '';
  expect(text).not.toMatch(/\b(payments?|pay|accept|checkout|cart|buy|sell|orders?|fees)\b/i);
});

test('the copy makes no promises: no free, cheap, fast or guarantee', () => {
  const { container } = render(<LandingPage wallet={makeWallet({ error: 'Freighter wallet not found.' })} />);
  const text = container.textContent ?? '';
  expect(text).not.toMatch(/\b(free|cheap|fast|guarantee)\b/i);
});
