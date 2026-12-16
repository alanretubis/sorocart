import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Home from '@/app/page';
import { DEFAULT_THEME } from '@/lib/themePresets';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
// It asks the server whether plans are on; PricingLink.test.tsx covers it.
jest.mock('@/components/site/PricingLink', () => ({ PricingLink: () => null }));

jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, select: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

// The real useAuthHydrated, with a controllable stand-in for the auth store and
// its persist API. The builder's data hooks are stubbed.
jest.setTimeout(20_000);

const KEY = 'GHYDRATE' + 'A'.repeat(48);
let mockKey: string | null = null;
let mockHydrated = false;
const mockListeners = new Set<() => void>();
let mockRehydrate: () => unknown = () => undefined;

jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: mockKey, isConnected: mockKey !== null, account: mockKey === null ? null : { id: mockKey, email: null, wallet: mockKey, method: 'WALLET', google: false } });
  return {
    useAuthStore: Object.assign(state, {
      persist: {
        hasHydrated: () => mockHydrated,
        rehydrate: () => mockRehydrate(),
        onFinishHydration: (fn: () => void) => {
          mockListeners.add(fn);
          return () => mockListeners.delete(fn);
        },
      },
    }),
  };
});
const mockDisconnect = jest.fn();
jest.mock('@/hooks/useStellarWallet', () => ({
  useWalletLink: () => ({ link: jest.fn(), wallets: ['Varial'], isLinking: false, error: null, clearError: jest.fn() }),
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: mockDisconnect, isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
jest.mock('@/hooks/useOrders', () => ({
  useOrders: () => ({ orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0, isLoading: false, error: null, fulfill: jest.fn(), cancel: jest.fn(), markIssueRead: jest.fn() }),
}));
jest.mock('@/hooks/useIssueCount', () => ({ useIssueCount: () => ({ unread: 0, open: 0 }) }));
jest.mock('@/hooks/useProducts', () => ({
  useProducts: () => ({ products: [], isLoading: false, addProduct: jest.fn(), removeProduct: jest.fn() }),
}));
jest.mock('@/hooks/useContactSubmissionCount', () => ({
  useContactSubmissionCount: () => ({ count: 0, isLoading: false }),
}));
jest.mock('@/hooks/useNewsletterSubscriberCount', () => ({
  useNewsletterSubscriberCount: () => ({ count: 0, isLoading: false }),
}));
jest.mock('@/hooks/useStorePublish', () => ({
  useStorePublish: () => ({ publishedAt: null, isLoading: false, statusError: false, isPublishing: false, publish: jest.fn(), error: null }),
}));
jest.mock('@/hooks/useStoreLayout', () => ({
  ...jest.requireActual('@/hooks/useStoreLayout'),
  useStoreLayout: () => ({
    components: [],
    theme: jest.requireActual('@/lib/themePresets').DEFAULT_THEME,
    pages: [],
    navigation: null,
    updateDraft: jest.fn(),
    saveError: null,
    hasUnsavedChanges: false,
    isSaving: false,
    flushSaves: jest.fn(async () => true),
    discard: jest.fn(),
    refreshDraft: jest.fn(async () => 'unchanged' as const),
    isLoading: false,
    loadError: false,
    authError: false,
    retryLoad: jest.fn(),
  }),
}));

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    configurable: true,
  });
});

beforeEach(() => {
  mockKey = null;
  mockHydrated = false;
  mockListeners.clear();
  mockRehydrate = () => undefined;
  mockDisconnect.mockReset();
  expect(DEFAULT_THEME).toBeDefined();
});

/** An asynchronous read that finishes when `finish` is called, with `key` stored. */
function pendingRead(key: string | null) {
  mockRehydrate = () => new Promise<void>(() => undefined);
  return () => {
    mockKey = key;
    mockHydrated = true;
    mockListeners.forEach((fn) => fn());
  };
}

const main = () => document.getElementById('main');

test('storage that cannot be read still shows the landing page, not a blank page', () => {
  // zustand returns undefined from rehydrate when localStorage is unavailable, and never fires the event.
  mockRehydrate = () => undefined;
  const { container } = render(<Home />);
  expect(container.querySelector('[data-landing]')).not.toBeNull();
  expect(screen.getByRole('main')).not.toHaveAttribute('aria-busy');
});

test('a rehydrate that throws still shows the landing page', () => {
  mockRehydrate = () => {
    throw new Error('storage blocked');
  };
  const { container } = render(<Home />);
  expect(container.querySelector('[data-landing]')).not.toBeNull();
});

test('before the read the header shows neither Sign in nor the visitor links', () => {
  pendingRead(KEY);
  render(<Home />);
  const banner = screen.getByRole('banner');
  expect(within(banner).queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  expect(within(banner).queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
  expect(banner.querySelector('[data-wallet-placeholder]')).not.toBeNull();
});

test('finishing the read as a visitor does not move focus to main', () => {
  const finish = pendingRead(null);
  render(<Home />);
  act(() => finish());
  expect(screen.getByRole('main')).toBeInTheDocument();
  expect(document.activeElement).not.toBe(main());
});

test('finishing the read as a connected owner does not move focus to main', () => {
  const finish = pendingRead(KEY);
  render(<Home />);
  act(() => finish());
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toBeInTheDocument();
  expect(document.activeElement).not.toBe(main());
});

test('a first render that is already connected does not move focus to main', () => {
  mockKey = KEY;
  mockHydrated = true;
  render(<Home />);
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toBeInTheDocument();
  expect(document.activeElement).not.toBe(main());
});

test('only disconnecting (connected to disconnected) moves focus to main', async () => {
  mockKey = KEY;
  mockHydrated = true;
  mockDisconnect.mockImplementation(() => {
    mockKey = null;
  });
  const { rerender } = render(<Home />);
  expect(document.activeElement).not.toBe(main());
  await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /GHYDRA…AAAAAA/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  rerender(<Home />);
  expect(document.activeElement).toBe(main());
});
