import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import Home from '@/app/page';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { createComponent } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreComponent, StoreDraft, StorePage } from '@/types/store';
import type { UseProductsResult } from '@/hooks/useProducts';
import type { UseOrdersResult } from '@/hooks/useOrders';
import { STORE_TEMPLATES } from '@/lib/templates';
import type { SampleProduct } from '@/lib/templates';
import { ProductDTO } from '@/types/product';

// What useSelectedStore returns (no store in the URL by default), and the wallet it was asked about.
// It asks the server whether plans are on; PricingLink.test.tsx covers it.
jest.mock('@/components/site/PricingLink', () => ({ PricingLink: () => null }));

const mockUseSelectedStore = jest.fn();
type MockSelected = { storeId: string | null; requestedId: string | null; stores: { id: string; handle: string; name: string }[]; limit: number; ready: boolean; notFound: boolean; loadFailed: boolean; loadMessage: string | null; select: jest.Mock; refresh: jest.Mock };
const noStore = (): MockSelected => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, loadFailed: false, loadMessage: null, select: jest.fn(), refresh: jest.fn() });
let mockSelected: MockSelected = noStore();
// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: (key: string | null) => { mockUseSelectedStore(key); return mockSelected; },
}));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

const KEY = 'GPAGETEST' + 'A'.repeat(47);

// Each test renders the whole builder and clicks through it with userEvent,
// which takes 3-5 s on a loaded machine; the 5 s default timed out under load.
jest.setTimeout(20_000);

jest.mock('sonner', () => ({ ...jest.requireActual('sonner'), toast: jest.fn() }));
// The connected wallet; a test may switch it mid-flow.
let mockPublicKey: string | null = 'GPAGETEST' + 'A'.repeat(47);
jest.mock('@/store/authStore', () => {
  // A wallet account whose id is its address, so the hooks' account key reads as the wallet.
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null, account: mockPublicKey === null ? null : { id: mockPublicKey, email: null, wallet: mockPublicKey, method: 'WALLET', google: false } });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
const mockConnectFreighter = jest.fn();
const mockHandleDisconnect = jest.fn();
jest.mock('@/hooks/useStellarWallet', () => ({
  useWalletLink: () => ({ link: jest.fn(), wallets: ['Varial'], isLinking: false, error: null, clearError: jest.fn() }),
  useStellarWallet: () => ({ connectFreighter: mockConnectFreighter, handleDisconnect: mockHandleDisconnect, isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
// Whether the stored session has been read; most tests start after it has.
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
// What useProducts returns; a test replaces it to control products and creates.
let mockProducts: UseProductsResult = { products: [], isLoading: false, isOffline: false, loadFailed: false, loadMessage: null, retryLoad: jest.fn(), addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() };
jest.mock('@/hooks/useProducts', () => ({
  useProducts: () => mockProducts,
}));
// What useOrders returns, and the wallet it was asked about.
const noOrders: UseOrdersResult = { orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0, isLoading: false, error: null, fulfill: jest.fn(), cancel: jest.fn(), markIssueRead: jest.fn() };
let mockOrders: UseOrdersResult = noOrders;
const mockUseOrders = jest.fn();
jest.mock('@/hooks/useOrders', () => ({
  useOrders: (key: string | null) => { mockUseOrders(key); return mockOrders; },
}));
jest.mock('@/hooks/useContactSubmissionCount', () => ({
  useContactSubmissionCount: () => ({ count: 0, isLoading: false }),
}));
// What useIssueCount returns, and the wallet it was asked about.
let mockIssueCount = { unread: 0, open: 0 };
const mockUseIssueCount = jest.fn();
jest.mock('@/hooks/useIssueCount', () => ({
  useIssueCount: (key: string | null) => { mockUseIssueCount(key); return mockIssueCount; },
}));
jest.mock('@/hooks/useNewsletterSubscriberCount', () => ({
  useNewsletterSubscriberCount: () => ({ count: 0, isLoading: false }),
}));
jest.mock('@/hooks/useStorePublish', () => ({
  useStorePublish: () => ({ publishedAt: null, isLoading: false, statusError: false, isPublishing: false, publish: jest.fn(), error: null }),
}));
jest.mock('@/hooks/useStoreLayout', () => ({ ...jest.requireActual('@/hooks/useStoreLayout'), useStoreLayout: jest.fn() }));

// jsdom has no crypto.randomUUID; hand out distinct uuid-shaped ids.
let uuidCount = 0;
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCount).padStart(12, '0')}` },
    configurable: true,
  });
});

const mockLayout = jest.mocked(useStoreLayout);
const mockToast = jest.mocked(toast);

const layout = (over: { components?: StoreComponent[]; pages?: StorePage[]; isLoading?: boolean; loadError?: boolean; updateDraft?: (p: Partial<StoreDraft>) => void }) => {
  mockLayout.mockReturnValue({
    components: over.components ?? [],
    theme: DEFAULT_THEME,
    pages: over.pages ?? [],
    navigation: null,
    updateDraft: over.updateDraft ?? jest.fn(),
    accountChanged: false,
    saveError: null,
    hasUnsavedChanges: false,
    isSaving: false,
    flushSaves: jest.fn(async () => true),
    discard: jest.fn(),
    refreshDraft: jest.fn(async () => 'unchanged' as const),
    isLoading: over.isLoading ?? false,
    loadError: over.loadError ?? false,
    authError: false,
    createdStoreId: null,
    retryLoad: jest.fn(),
  });
};

beforeEach(() => {
  mockSelected = noStore();
  mockUseSelectedStore.mockClear();
  mockLayout.mockReset();
  mockToast.mockClear();
  mockProducts = { products: [], isLoading: false, isOffline: false, loadFailed: false, loadMessage: null, retryLoad: jest.fn(), addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() };
  mockOrders = noOrders;
  mockUseOrders.mockClear();
  mockPublicKey = KEY;
  mockHydrated = true;
  mockConnectFreighter.mockReset();
  mockHandleDisconnect.mockReset();
});

const noStartingPoint = () => {
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start from template' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
};

async function openStoreMenu() {
  const summary = await screen.findByText('Store', { selector: 'summary' });
  if (!summary.parentElement?.hasAttribute('open')) await userEvent.click(summary);
}

test('while the draft loads, neither the picker nor Start from template shows', () => {
  layout({ isLoading: true });
  render(<Home />);
  // The header's wallet chip shows the connected (short) address.
  expect(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ })).toBeInTheDocument();
  noStartingPoint();
});

test('after a load error, neither the picker nor Start from template shows', () => {
  layout({ loadError: true });
  render(<Home />);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  noStartingPoint();
});

test('a loaded empty store shows the picker; Apply saves once, focuses the Editing heading and toasts once', async () => {
  const updateDraft = jest.fn();
  layout({ updateDraft });
  render(<Home />);
  expect(screen.getByRole('heading', { name: 'Choose a starting point' })).toBeInTheDocument();
  // Marketplace offers sample products; unticked, so the only toast is the template's.
  await userEvent.click(screen.getByRole('checkbox', { name: 'Add sample products' }));
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  const saved: Partial<StoreDraft> = updateDraft.mock.calls[0][0];
  expect(Object.keys(saved).sort()).toEqual(['components', 'navigation', 'pages', 'theme']);
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toHaveFocus();
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(mockToast).toHaveBeenCalledWith('Template applied');
});

test('a loaded store with content offers Start from template, and confirming focuses the Editing heading', async () => {
  const updateDraft = jest.fn();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], updateDraft });
  render(<Home />);
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  await openStoreMenu();
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  // Marketplace offers sample products; unticked, so the only toast is the template's.
  await userEvent.click(screen.getByRole('checkbox', { name: 'Add sample products' }));
  await userEvent.click(screen.getByRole('button', { name: 'Replace store' }));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toHaveFocus();
  expect(mockToast).toHaveBeenCalledTimes(1);
});

test('the builder starts with auto-save off, and the switch turns it on and remembers it', async () => {
  window.localStorage.clear();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  const { unmount } = render(<Home />);
  const toggle = screen.getByRole('switch', { name: 'Auto-save' });
  expect(toggle).not.toBeChecked();
  expect(mockLayout).toHaveBeenLastCalledWith(KEY, expect.objectContaining({ autoSave: false, storeId: null }));
  await userEvent.click(toggle);
  expect(toggle).toBeChecked();
  expect(mockLayout).toHaveBeenLastCalledWith(KEY, expect.objectContaining({ autoSave: true, storeId: null }));
  unmount();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  expect(await screen.findByRole('switch', { name: 'Auto-save' })).toBeChecked();
  window.localStorage.clear();
});

test('the builder sidebar starts open with the palette as its last section', () => {
  window.localStorage.clear();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  const sidebar = document.getElementById('builder-sidebar')!;
  expect(sidebar).not.toHaveAttribute('hidden');
  expect(screen.getByRole('button', { name: 'Hide Blocks' })).toHaveAttribute('aria-expanded', 'true');
  expect(sidebar).toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
  const headings = Array.from(sidebar.querySelectorAll('h3')).map((h) => h.textContent);
  expect(headings).toEqual(['Add Component']);
});

test('hiding the sidebar hides all of it, keeps the toggle, and is remembered', async () => {
  window.localStorage.clear();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  const { unmount } = render(<Home />);
  await userEvent.click(screen.getByRole('button', { name: 'Hide Blocks' }));
  expect(document.getElementById('builder-sidebar')).toHaveClass('hidden', 'lg:hidden');
  expect(screen.getByRole('button', { name: 'Show Blocks' })).toHaveAttribute('aria-expanded', 'false');
  unmount();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  expect(await screen.findByRole('button', { name: 'Show Blocks' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show Blocks' }));
  expect(document.getElementById('builder-sidebar')).toHaveClass('lg:flex');
  expect(screen.getByRole('button', { name: 'Add Hero' })).toBeInTheDocument();
  window.localStorage.clear();
});

// jsdom has no matchMedia, so the page is narrow unless a test makes it wide.
type MediaListener = (event: { matches: boolean }) => void;
function mockWidth(wide: boolean) {
  const listeners = new Set<MediaListener>();
  const mql = {
    matches: wide,
    addEventListener: (_: string, l: MediaListener) => listeners.add(l),
    removeEventListener: (_: string, l: MediaListener) => listeners.delete(l),
  };
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: () => mql });
  return {
    resize(matches: boolean) {
      mql.matches = matches;
      act(() => listeners.forEach((l) => l({ matches })));
    },
  };
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  window.localStorage.clear();
});

const sidebarHeadings = () => Array.from(document.getElementById('builder-sidebar')!.querySelectorAll('h3')).map((h) => h.textContent);

describe.each([['narrow', false], ['wide', true]])('%s layout', (_name, isWide) => {
  beforeEach(() => { if (isWide) mockWidth(true); });

  test('the library starts in its Blocks view and the inspector starts hidden', async () => {
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    await screen.findByRole('button', { name: 'Edit text block' });
    expect(sidebarHeadings()).toEqual(['Add Component']);
    if (isWide) expect(document.getElementById('builder-settings')).not.toBeVisible();
    else expect(document.getElementById('builder-settings')).toBeNull();
    expect(screen.queryByRole('button', { name: /settings panel/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Manage Products', level: 3 })).not.toBeInTheDocument();
  });

  test('Edit opens block settings in the inspector on wide screens and inline otherwise', async () => {
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    const edit = await screen.findByRole('button', { name: 'Edit text block' });
    await userEvent.click(edit);
    expect(document.querySelector('[data-block-panel]')).not.toBeNull();
    if (isWide) expect(screen.getByRole('complementary', { name: 'Block inspector' }).querySelector('[data-block-panel]')).not.toBeNull();
    expect(edit).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(edit);
    expect(document.querySelector('[data-block-panel]')).toBeNull();
    expect(edit).toHaveFocus();
  });

  test('Preview and Publish are visible while Store groups owner tools', async () => {
    mockSelected = { ...noStore(), storeId: 's-1', stores: [{ id: 's-1', handle: 'cedar-goods', name: 'Cedar' }] };
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    await openStoreMenu();
    const row = screen.getByRole('region', { name: 'Builder controls' });
    for (const name of ['Start from template', 'Store settings', 'Publish']) {
      expect(within(row).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(row).getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/s/cedar-goods/preview');
    expect(within(row).getByRole('link', { name: /^Products/ })).toHaveAttribute('href', '/products');
    expect(within(row).getByText(/Not published yet/)).toBeInTheDocument();
  });
});

describe('the Orders link in the toolbar', () => {
  const row = async () => {
    await openStoreMenu();
    return screen.getByRole('navigation', { name: 'Store operations' });
  };
  test('shows the pending count and links to /orders', async () => {
    mockOrders = { ...noOrders, pendingCount: 2 };
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    const link = within(await row()).getByRole('link', { name: 'Orders (2)' });
    expect(link).toHaveAttribute('href', '/orders');
    expect(link).toHaveAttribute('title', 'Pending orders');
  });
  test('shows "Orders" alone when none are pending, and no count while loading', async () => {
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    const { unmount } = render(<Home />);
    expect(within(await row()).getByRole('link', { name: 'Orders' })).toBeInTheDocument();
    unmount();
    mockOrders = { ...noOrders, isLoading: true, pendingCount: 0 };
    render(<Home />);
    expect(within(await row()).getByRole('link', { name: 'Orders' })).toBeInTheDocument();
  });
  test('asks for orders only with a connected wallet', async () => {
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    await row();
    expect(mockUseOrders).toHaveBeenLastCalledWith(KEY);
  });
});

describe('the Issues link in the toolbar', () => {
  const row = async () => {
    await openStoreMenu();
    return screen.getByRole('navigation', { name: 'Store operations' });
  };
  afterEach(() => { mockIssueCount = { unread: 0, open: 0 }; });
  test('shows the unread count right after Orders and opens the Issues filter', async () => {
    mockIssueCount = { unread: 2, open: 3 };
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    const r = await row();
    const link = within(r).getByRole('link', { name: 'Issues (2)' });
    expect(link).toHaveAttribute('href', '/orders?filter=issues');
    const links = within(r).getAllByRole('link');
    expect(links[links.indexOf(within(r).getByRole('link', { name: /^Orders/ })) + 1]).toBe(link);
    expect(mockUseIssueCount).toHaveBeenLastCalledWith(KEY);
  });
  test('is not shown when nothing is unread', async () => {
    mockIssueCount = { unread: 0, open: 3 };
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    await row();
    expect(screen.queryByRole('link', { name: /^Issues/ })).not.toBeInTheDocument();
  });
});

describe('the Discounts link in the toolbar', () => {
  test('links to /discounts right after Orders', async () => {
    layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
    render(<Home />);
    await openStoreMenu();
    const row = screen.getByRole('navigation', { name: 'Store operations' });
    const link = within(row).getByRole('link', { name: 'Discounts' });
    expect(link).toHaveAttribute('href', '/discounts');
    const links = within(row).getAllByRole('link');
    expect(links[links.indexOf(within(row).getByRole('link', { name: /^Orders/ })) + 1]).toBe(link);
  });
});

test('Preview follows the page being edited', async () => {
  const about: StorePage = { id: 'p-about', title: 'About', slug: 'about', components: [] };
  mockSelected = { ...noStore(), storeId: 's-1', stores: [{ id: 's-1', handle: 'cedar-goods', name: 'Cedar' }] };
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], pages: [about] });
  render(<Home />);
  await userEvent.selectOptions(await screen.findByLabelText('Editing page'), 'p-about');
  expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/s/cedar-goods/preview/about');
});

test('Store settings opens the editor and sign-in tabs', async () => {
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await openStoreMenu();
  await userEvent.click(await screen.findByRole('button', { name: 'Store settings' }));
  const dialog = await screen.findByRole('dialog', { name: 'Store settings' });
  expect(within(dialog).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pages', 'Navigation', 'Identity', 'Storefront', 'Sign-in', 'Dashboard']);
  expect(within(dialog).getByRole('tab', { name: 'Identity' })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(within(dialog).getByRole('tab', { name: 'Pages' }));
  expect(within(dialog).getByLabelText('New page title')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('tab', { name: 'Identity' }));
  expect(within(dialog).getByLabelText('Store name')).toBeInTheDocument();
  expect(within(dialog).getByRole('heading', { name: 'Store Theme' })).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('tab', { name: 'Dashboard' }));
  expect(within(dialog).getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});

test('adding a page in Store settings saves it to the draft and shows it in the page switcher', async () => {
  const updateDraft = jest.fn();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], updateDraft });
  render(<Home />);
  expect(screen.getByLabelText('Editing page')).toHaveValue('home');
  await openStoreMenu();
  await userEvent.click(await screen.findByRole('button', { name: 'Manage pages' }));
  await userEvent.type(await screen.findByLabelText('New page title'), 'About');
  await userEvent.click(screen.getByRole('button', { name: 'Add page' }));
  expect(updateDraft).toHaveBeenCalledWith({ pages: [expect.objectContaining({ title: 'About', slug: 'about' })] });
});

test('the navigation shortcut opens its tab and Edit selected page returns to the builder heading', async () => {
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await openStoreMenu();
  const shortcut = await screen.findByRole('button', { name: 'Store navigation' });
  await userEvent.click(shortcut);
  const dialog = await screen.findByRole('dialog', { name: 'Store settings' });
  expect(within(dialog).getByRole('tab', { name: 'Navigation' })).toHaveAttribute('aria-selected', 'true');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(shortcut).toHaveFocus());
  await userEvent.click(screen.getByRole('button', { name: 'Manage pages' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Edit selected page' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Editing: Home' })).toHaveFocus());
});

test('Store settings is not offered while the draft loads or failed to load', () => {
  layout({ isLoading: true });
  const { unmount } = render(<Home />);
  expect(screen.queryByRole('button', { name: 'Store settings' })).not.toBeInTheDocument();
  unmount();
  layout({ loadError: true });
  render(<Home />);
  expect(screen.queryByRole('button', { name: 'Store settings' })).not.toBeInTheDocument();
});

test('the page switcher changes the page being edited and clears the selection', async () => {
  const about: StorePage = { id: 'p-about', title: 'About', slug: 'about', components: [createComponent('HERO', 'h1', 0)] };
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], pages: [about] });
  render(<Home />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(screen.getByLabelText('Editing page')).toHaveValue('home');
  await userEvent.selectOptions(screen.getByLabelText('Editing page'), 'p-about');
  expect(screen.getByRole('heading', { name: 'Editing: About' })).toBeInTheDocument();
  expect(screen.getByLabelText('Editing page')).toHaveValue('p-about');
  expect(document.querySelector('[data-block-panel]')).toBeNull();
});

test('the selection clears when the selected block is deleted from outside the canvas', async () => {
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0), createComponent('HERO', 'h1', 1)] });
  const { rerender } = render(<Home />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(document.querySelector('[data-block-panel]')).not.toBeNull();
  layout({ components: [createComponent('HERO', 'h1', 0)] });
  rerender(<Home />);
  expect(document.querySelector('[data-block-panel]')).toBeNull();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0), createComponent('HERO', 'h1', 1)] });
  rerender(<Home />);
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'false');
});

test('resizing between wide and narrow keeps the selected block and its inline settings', async () => {
  const media = mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await userEvent.click(await screen.findByRole('button', { name: 'Edit text block' }));
  media.resize(false);
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('[data-block-panel]')).not.toBeNull();
  media.resize(true);
  expect(document.querySelector('[data-block-panel]')).not.toBeNull();
});

// ---- Sample products ----

// A real template that carries sample products: Retail and its eight samples.
const withSamples = STORE_TEMPLATES.find((t) => t.id === 'retail')!;
const SAMPLES = withSamples.sampleProducts;

const existing: ProductDTO = { id: 'p1', name: 'Mug', description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 3, lowStockThreshold: 1 };

const fetchMock = jest.fn();
// The owner's store list and that store's products, as the server has them now.
const answers = (products: unknown) => async (url: string) => ({
  ok: true, json: async () => (url === '/api/stores' ? { stores: [{ id: 's-1', handle: 'shop', name: 'Shop' }], limit: 1 } : { products }),
});
const serverHas = (products: ProductDTO[]) => fetchMock.mockImplementation(answers(products));

const realFetch = globalThis.fetch;
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const sampleBox = () => screen.queryByRole('checkbox', { name: 'Add sample products' });

async function applyWithSamples(ticked = true) {
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  if (!ticked) await userEvent.click(sampleBox()!);
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
}

test('with samples ticked and no products on the server, addProduct is called once per sample in order', async () => {
  const updateDraft = jest.fn();
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  serverHas([]);
  layout({ updateDraft });
  render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 8 sample products'));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/stores', '/api/store/products?storeId=s-1']);
  expect(addProduct.mock.calls.map((c) => c[0])).toEqual(SAMPLES);
  expect(mockToast).toHaveBeenCalledWith('Template applied');
});

test('samples are not added when the box is unticked', async () => {
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  serverHas([]);
  layout({});
  render(<Home />);
  await applyWithSamples(false);
  expect(mockToast).toHaveBeenCalledWith('Template applied');
  await act(async () => undefined);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(addProduct).not.toHaveBeenCalled();
});

test.each([
  ['products exist', { products: [existing], isLoading: false }],
  ['products are loading', { products: [], isLoading: true }],
])('samples are not offered or added when %s', async (_name, state) => {
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, ...state, addProduct };
  serverHas([]);
  layout({});
  render(<Home />);
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  expect(sampleBox()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await act(async () => undefined);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(addProduct).not.toHaveBeenCalled();
});

test('samples are not added when the server check finds products, and the owner is told', async () => {
  const updateDraft = jest.fn();
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  serverHas([existing]);
  layout({ updateDraft });
  render(<Home />);
  await applyWithSamples();
  await waitFor(() =>
    expect(mockToast).toHaveBeenCalledWith('Template applied. Sample products were not added because your store already has products.'),
  );
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(addProduct).not.toHaveBeenCalled();
});

test.each([
  ['the request rejects', () => fetchMock.mockRejectedValue(new Error('offline'))],
  ['the server answers an error', () => fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Internal Server Error' }) })],
  ['the answer has no product list', () => fetchMock.mockImplementation(answers(undefined))],
  ['the store list is missing', () => fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })],
  ["the store's products cannot be read", () => fetchMock.mockImplementation(async (url: string) => (url === '/api/stores' ? answers([])(url) : { ok: false, json: async () => ({}) }))],
])('samples are not added when the server check fails (%s), and the owner is told', async (_name, fail) => {
  const updateDraft = jest.fn();
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  fail();
  layout({ updateDraft });
  render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Template applied, but sample products could not be added.'));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(addProduct).not.toHaveBeenCalled();
});

test('an owner whose store does not exist yet has no products to mix with: samples are added', async () => {
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ stores: [], limit: 1 }) });
  layout({});
  render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 8 sample products'));
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/stores']);
});

test('when the stores cannot be loaded the builder says so with a retry and loads nothing', async () => {
  mockSelected = { ...noStore(), loadFailed: true };
  layout({});
  render(<Home />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your stores.");
  expect(screen.queryByRole('group', { name: 'Publish' })).not.toBeInTheDocument();
  noStartingPoint();
  expect(mockUseOrders).toHaveBeenLastCalledWith(null);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mockSelected.refresh).toHaveBeenCalled();
});

test('a rejecting addProduct still applies the template, tries the rest and shows the failure toast', async () => {
  const updateDraft = jest.fn();
  const addProduct = jest.fn((p: SampleProduct) => (p.name === SAMPLES[1].name ? Promise.reject(new Error('nope')) : Promise.resolve()));
  mockProducts = { ...mockProducts, addProduct };
  serverHas([]);
  layout({ updateDraft });
  render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Template applied, but some sample products could not be added.'));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(addProduct).toHaveBeenCalledTimes(SAMPLES.length);
  expect(mockToast).not.toHaveBeenCalledWith(expect.stringMatching(/^Added/));
});

test('a second Apply while the samples are being created adds nothing more', async () => {
  let release: () => void = () => undefined;
  const first = new Promise<void>((resolve) => {
    release = resolve;
  });
  const addProduct = jest.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  serverHas([]);
  layout({});
  render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(addProduct).toHaveBeenCalledTimes(1));
  // The mocked draft stays empty, so the picker is still there to apply again.
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await act(async () => {
    release();
  });
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 8 sample products'));
  expect(addProduct).toHaveBeenCalledTimes(SAMPLES.length);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  // The skipped Apply says why no samples came from it.
  expect(mockToast).toHaveBeenCalledWith('Sample products are still being added. Try again in a moment.');
});

test('one sample product is announced in the singular', async () => {
  const one = jest.replaceProperty(withSamples, 'sampleProducts', [SAMPLES[0]]);
  try {
    const addProduct = jest.fn().mockResolvedValue(undefined);
    mockProducts = { ...mockProducts, addProduct };
    serverHas([]);
    layout({});
    render(<Home />);
    await applyWithSamples();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 1 sample product'));
    expect(addProduct).toHaveBeenCalledTimes(1);
  } finally {
    one.restore();
  }
});

test('switching accounts while samples are being added stops adding them, and the owner is told', async () => {
  let release: () => void = () => undefined;
  const first = new Promise<void>((resolve) => {
    release = resolve;
  });
  const addProduct = jest.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  serverHas([]);
  layout({});
  const { rerender } = render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(addProduct).toHaveBeenCalledTimes(1));
  mockPublicKey = 'GOTHER' + 'B'.repeat(50);
  rerender(<Home />);
  await act(async () => {
    release();
  });
  // Only the one already under way went to the first wallet; none went to the second.
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 1 of 8 sample products before you switched accounts. The rest were not added.'));
  expect(addProduct).toHaveBeenCalledTimes(1);
  expect(mockToast).not.toHaveBeenCalledWith(expect.stringMatching(/^Added \d+ sample/));
});

test('switching accounts while the server is being checked adds no samples, and the owner is told', async () => {
  let answer: (v: unknown) => void = () => undefined;
  fetchMock.mockReturnValue(new Promise((resolve) => {
    answer = resolve;
  }));
  const addProduct = jest.fn().mockResolvedValue(undefined);
  mockProducts = { ...mockProducts, addProduct };
  layout({});
  const { rerender } = render(<Home />);
  await applyWithSamples();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  mockPublicKey = 'GOTHER' + 'B'.repeat(50);
  rerender(<Home />);
  await act(async () => {
    answer({ ok: true, json: async () => ({ stores: [], limit: 1 }) });
  });
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Sample products were not added because you switched accounts.'));
  expect(addProduct).not.toHaveBeenCalled();
});

describe('the site header and landing page', () => {
  const landing = (container: HTMLElement) => container.querySelector('[data-landing]');

  test('before hydration neither the landing page nor the builder renders', () => {
    mockHydrated = false;
    mockPublicKey = null;
    layout({});
    const { container } = render(<Home />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('aria-busy', 'true');
    expect(main).toBeEmptyDOMElement();
    expect(landing(container)).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Editing:/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/connect your wallet/i)).not.toBeInTheDocument();
  });

  test('before hydration a stored session does not show the builder either', () => {
    mockHydrated = false;
    layout({});
    const { container } = render(<Home />);
    expect(landing(container)).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Editing:/ })).not.toBeInTheDocument();
  });

  test("disconnected and hydrated shows the landing page and the header's Sign in", () => {
    mockPublicKey = null;
    layout({});
    const { container } = render(<Home />);
    expect(landing(container)).not.toBeNull();
    expect(screen.getByRole('main')).not.toHaveAttribute('aria-busy');
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent('SoroCart: a store builder on the Stellar network.');
    expect(screen.queryByRole('heading', { name: /^Editing:/ })).not.toBeInTheDocument();
    // The old in-body title, button and hint are gone.
    expect(screen.queryByRole('button', { name: 'Connect Freighter Wallet' })).not.toBeInTheDocument();
    expect(screen.queryByText('Please connect your wallet to start building your store.')).not.toBeInTheDocument();
  });

  test("Connect a wallet, in the hero or the header's sign-in dialog, calls connectFreighter once", async () => {
    mockPublicKey = null;
    layout({});
    render(<Home />);
    await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Connect a wallet' }));
    expect(mockConnectFreighter).toHaveBeenCalledTimes(1);
    mockConnectFreighter.mockClear();
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign in' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Sign in to SoroCart' })).getByRole('button', { name: 'Connect a wallet' }));
    expect(mockConnectFreighter).toHaveBeenCalledTimes(1);
  });

  test('connected shows the builder and the short address in the header, with no [data-landing]', () => {
    layout({});
    const { container } = render(<Home />);
    expect(screen.getByRole('heading', { name: 'Editing: Home' })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).queryByText(KEY)).not.toBeInTheDocument();
    expect(landing(container)).toBeNull();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.queryByText('Connected:')).not.toBeInTheDocument();
  });

  test('Sign out from the header menu calls handleDisconnect', async () => {
    layout({});
    render(<Home />);
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(mockHandleDisconnect).toHaveBeenCalledTimes(1);
  });

  test('the builder view has exactly one h1 (sr-only) and the landing view has exactly one', () => {
    layout({});
    const { unmount } = render(<Home />);
    const builderH1s = screen.getAllByRole('heading', { level: 1 });
    expect(builderH1s).toHaveLength(1);
    expect(builderH1s[0]).toHaveTextContent('SoroCart builder');
    expect(builderH1s[0]).toHaveClass('sr-only');
    unmount();
    mockPublicKey = null;
    render(<Home />);
    const landingH1s = screen.getAllByRole('heading', { level: 1 });
    expect(landingH1s).toHaveLength(1);
    expect(landingH1s[0]).not.toHaveClass('sr-only');
  });

  test('after Sign out focus lands on main', async () => {
    layout({});
    mockHandleDisconnect.mockImplementation(() => {
      mockPublicKey = null;
    });
    const { rerender } = render(<Home />);
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    rerender(<Home />);
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveFocus();
  });

  test('first render with no session does not move focus to main', () => {
    mockPublicKey = null;
    layout({});
    render(<Home />);
    expect(screen.getByRole('main')).not.toHaveFocus();
  });
});

describe('the selected store', () => {
  const STORES = [{ id: 's-1', handle: 'my-store', name: '' }, { id: 's-2', handle: 'second', name: 'Second shop' }];

  test('the layout and every owner hook get the selected store; links keep the store from the URL', async () => {
    mockSelected = { ...noStore(), storeId: 's-2', requestedId: 's-2', stores: STORES, limit: 2 };
    layout({ components: [] });
    render(<Home />);
    expect(mockUseSelectedStore).toHaveBeenLastCalledWith(KEY);
    expect(mockLayout).toHaveBeenLastCalledWith(KEY, expect.objectContaining({ storeId: 's-2' }));
    await openStoreMenu();
    expect(screen.getByRole('link', { name: /^Products/ })).toHaveAttribute('href', '/products?store=s-2');
    expect(screen.getByRole('link', { name: /^Orders/ })).toHaveAttribute('href', '/orders?store=s-2');
    expect(screen.getByRole('link', { name: 'Discounts' })).toHaveAttribute('href', '/discounts?store=s-2');
  });

  test('the switcher sits in the builder controls and switching selects the store', async () => {
    mockSelected = { ...noStore(), storeId: 's-1', requestedId: null, stores: STORES, limit: 2 };
    layout({ components: [] });
    const { container } = render(<Home />);
    const switcher = container.querySelector('[data-store-switcher]') as HTMLDetailsElement;
    expect(within(screen.getByRole('region', { name: 'Builder controls' })).getByText('my-store', { selector: 'summary span' })).toBeInTheDocument();
    switcher.open = true;
    await userEvent.click(within(switcher).getByRole('button', { name: /^Second shop/ }));
    await waitFor(() => expect(mockSelected.select).toHaveBeenCalledWith('s-2'));
  });

  // A builder whose draft has unsaved edits, with flushSaves resolving `saved`; returns the switcher and the mock.
  const withUnsavedEdits = (saved: boolean) => {
    mockSelected = { ...noStore(), storeId: 's-1', stores: STORES, limit: 3 };
    layout({ components: [] });
    const flushSaves = jest.fn(async () => saved);
    const base = mockLayout(null);
    mockLayout.mockReturnValue({ ...base, hasUnsavedChanges: true, flushSaves });
    const { container } = render(<Home />);
    const switcher = container.querySelector('[data-store-switcher]') as HTMLDetailsElement;
    return { switcher, flushSaves };
  };
  const chooseSecondStore = async (switcher: HTMLDetailsElement) => {
    switcher.open = true;
    await userEvent.click(within(switcher).getByRole('button', { name: /^Second shop/ }));
  };

  test('with auto-save on, unsaved changes are saved before switching, and a failed save keeps the store', async () => {
    window.localStorage.setItem('sorocart-autosave', 'true');
    try {
      const { switcher, flushSaves } = withUnsavedEdits(false);
      await waitFor(() => expect(screen.getByRole('switch', { name: 'Auto-save' })).toBeChecked());
      await chooseSecondStore(switcher);
      await waitFor(() => expect(flushSaves).toHaveBeenCalled());
      expect(screen.queryByRole('alertdialog', { name: 'Unsaved changes' })).not.toBeInTheDocument();
      expect(mockSelected.select).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledWith("Your changes couldn't be saved, so the store wasn't switched. Try again.");
    } finally {
      window.localStorage.clear();
    }
  });

  // A save that failed leaves nothing marked unsaved (the edit was queued), but the store's saved draft is behind.
  const withFailedSave = (saved: boolean) => {
    mockSelected = { ...noStore(), storeId: 's-1', stores: STORES, limit: 3 };
    layout({ components: [] });
    const flushSaves = jest.fn(async () => saved);
    const base = mockLayout(null);
    mockLayout.mockReturnValue({ ...base, hasUnsavedChanges: false, isSaving: false, saveError: 'Your latest changes couldn\'t be saved.', flushSaves });
    const { container } = render(<Home />);
    const switcher = container.querySelector('[data-store-switcher]') as HTMLDetailsElement;
    return { switcher, flushSaves };
  };

  test('with auto-save on, a save that already failed is retried before switching, and a second failure keeps the store', async () => {
    window.localStorage.setItem('sorocart-autosave', 'true');
    try {
      const { switcher, flushSaves } = withFailedSave(false);
      await waitFor(() => expect(screen.getByRole('switch', { name: 'Auto-save' })).toBeChecked());
      await chooseSecondStore(switcher);
      await waitFor(() => expect(flushSaves).toHaveBeenCalled());
      expect(mockSelected.select).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledWith("Your changes couldn't be saved, so the store wasn't switched. Try again.");
    } finally {
      window.localStorage.clear();
    }
  });

  test('with auto-save off, a save that already failed asks first instead of switching', async () => {
    const { switcher, flushSaves } = withFailedSave(false);
    await chooseSecondStore(switcher);
    expect(await screen.findByRole('alertdialog', { name: 'Unsaved changes' })).toBeInTheDocument();
    expect(mockSelected.select).not.toHaveBeenCalled();
    expect(flushSaves).not.toHaveBeenCalled();
  });

  describe('with auto-save off and unsaved changes, switching asks first', () => {
    test('Save and switch saves, then switches', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(true);
      await chooseSecondStore(switcher);
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      expect(flushSaves).not.toHaveBeenCalled();
      expect(mockSelected.select).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save and switch' }));
      await waitFor(() => expect(mockSelected.select).toHaveBeenCalledWith('s-2'));
      expect(flushSaves).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    });

    test('a failed Save and switch stays on the store and shows the error', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(false);
      await chooseSecondStore(switcher);
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save and switch' }));
      await waitFor(() => expect(flushSaves).toHaveBeenCalled());
      expect(await within(dialog).findByRole('alert')).toHaveTextContent("Your changes couldn't be saved");
      expect(mockSelected.select).not.toHaveBeenCalled();
    });

    test('Discard changes switches without saving', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(true);
      await chooseSecondStore(switcher);
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
      expect(mockSelected.select).toHaveBeenCalledWith('s-2');
      expect(flushSaves).not.toHaveBeenCalled();
      expect(mockLayout.mock.results.at(-1)?.value.discard).toHaveBeenCalled();
    });

    test('Discard changes before Create store puts back the saved draft, even if Create store is then cancelled', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(true);
      const { discard } = mockLayout.mock.results.at(-1)?.value as { discard: jest.Mock };
      switcher.open = true;
      await userEvent.click(within(switcher).getByRole('button', { name: 'Create store' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
      expect(discard).toHaveBeenCalledTimes(1);
      const create = await screen.findByRole('dialog', { name: 'Create store' });
      await userEvent.click(within(create).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create store' })).not.toBeInTheDocument());
      expect(flushSaves).not.toHaveBeenCalled();
      expect(mockSelected.select).not.toHaveBeenCalled();
    });

    test('Cancel stays on the store and saves nothing', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(true);
      await chooseSecondStore(switcher);
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(mockSelected.select).not.toHaveBeenCalled();
      expect(flushSaves).not.toHaveBeenCalled();
    });

    test('Create store asks first too, and opens the create dialog after the choice', async () => {
      const { switcher, flushSaves } = withUnsavedEdits(true);
      switcher.open = true;
      await userEvent.click(within(switcher).getByRole('button', { name: 'Create store' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
      expect(screen.queryByRole('dialog', { name: 'Create store' })).not.toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save and switch' }));
      expect(await screen.findByRole('dialog', { name: 'Create store' })).toBeInTheDocument();
      expect(flushSaves).toHaveBeenCalledTimes(1);
    });
  });

  test('an unknown store in the URL says so, offers the first store and loads nothing', () => {
    mockSelected = { ...noStore(), requestedId: 's-x', stores: STORES, notFound: true };
    layout({ components: [] });
    render(<Home />);
    expect(screen.getByText("We couldn't find that store.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open your first store' })).toHaveAttribute('href', '/');
    expect(mockLayout).toHaveBeenLastCalledWith(null, expect.anything());
    expect(screen.queryByRole('heading', { name: /^Editing:/ })).not.toBeInTheDocument();
  });

  test('while the store list loads, the builder waits and loads nothing', () => {
    mockSelected = { ...noStore(), ready: false };
    layout({ components: [] });
    render(<Home />);
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
    expect(mockLayout).toHaveBeenLastCalledWith(null, expect.anything());
  });

  test('a first save that creates the store puts it in the URL', () => {
    layout({ components: [] });
    render(<Home />);
    const options = mockLayout.mock.calls.at(-1)![1]!;
    options.onStoreCreated!('s-new');
    expect(mockSelected.select).toHaveBeenCalledWith('s-new');
    expect(mockSelected.refresh).toHaveBeenCalled();
  });
});

test('products that could not be loaded are a load error with a retry: no samples, and no count of none', async () => {
  layout({ components: [createComponent('TEXT_BLOCK', 'h1', 0)] });
  const retryLoad = jest.fn();
  mockProducts = { ...mockProducts, loadFailed: true, retryLoad };
  render(<Home />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your products.");
  expect(screen.queryByText('Products (0)')).not.toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
  expect(retryLoad).toHaveBeenCalledTimes(1);
});

test('a draft refused because another account is signed in says to reload', () => {
  layout({ loadError: true });
  mockLayout.mockReturnValue({ ...mockLayout({} as never), accountChanged: true });
  render(<Home />);
  expect(screen.getByRole('alert')).toHaveTextContent('You are now signed in to a different account. Reload this page to continue.');
});
