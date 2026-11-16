import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import Home from '@/app/page';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { createComponent } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreComponent, StoreDraft, StorePage } from '@/types/store';
import { SETTINGS_COLLAPSED_STORAGE_KEY } from '@/hooks/useCollapsedPreference';
import { SIDEBAR_COLLAPSED_STORAGE_KEY } from '@/hooks/useSidebarCollapsedPreference';
import type { UseProductsResult } from '@/hooks/useProducts';
import { STORE_TEMPLATES } from '@/lib/templates';
import type { SampleProduct } from '@/lib/templates';
import { ProductDTO } from '@/types/product';

const KEY = 'GPAGETEST' + 'A'.repeat(47);

// Each test renders the whole builder and clicks through it with userEvent,
// which takes 3-5 s on a loaded machine; the 5 s default timed out under load.
jest.setTimeout(20_000);

jest.mock('sonner', () => ({ ...jest.requireActual('sonner'), toast: jest.fn() }));
// The connected wallet; a test may switch it mid-flow.
let mockPublicKey: string | null = 'GPAGETEST' + 'A'.repeat(47);
jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
const mockConnectFreighter = jest.fn();
const mockHandleDisconnect = jest.fn();
jest.mock('@/hooks/useStellarWallet', () => ({
  useStellarWallet: () => ({ connectFreighter: mockConnectFreighter, handleDisconnect: mockHandleDisconnect, isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
// Whether the stored session has been read; most tests start after it has.
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
// What useProducts returns; a test replaces it to control products and creates.
let mockProducts: UseProductsResult = { products: [], isLoading: false, addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() };
jest.mock('@/hooks/useProducts', () => ({
  useProducts: () => mockProducts,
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
    saveError: null,
    hasUnsavedChanges: false,
    isSaving: false,
    flushSaves: jest.fn(async () => true),
    refreshDraft: jest.fn(async () => 'unchanged' as const),
    isLoading: over.isLoading ?? false,
    loadError: over.loadError ?? false,
    authError: false,
    retryLoad: jest.fn(),
  });
};

beforeEach(() => {
  mockLayout.mockReset();
  mockToast.mockClear();
  mockProducts = { products: [], isLoading: false, addProduct: jest.fn(), updateProduct: jest.fn(), removeProduct: jest.fn() };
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
  expect(mockLayout).toHaveBeenLastCalledWith(KEY, { autoSave: false });
  await userEvent.click(toggle);
  expect(toggle).toBeChecked();
  expect(mockLayout).toHaveBeenLastCalledWith(KEY, { autoSave: true });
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
  expect(screen.getByRole('button', { name: 'Hide sidebar' })).toHaveAttribute('aria-expanded', 'true');
  expect(sidebar).toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
  const headings = Array.from(sidebar.querySelectorAll('h3')).map((h) => h.textContent);
  expect(headings.slice(-2)).toEqual(['Manage Products', 'Add Component']);
});

test('hiding the sidebar hides all of it, keeps the toggle, and is remembered', async () => {
  window.localStorage.clear();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  const { unmount } = render(<Home />);
  await userEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(document.getElementById('builder-sidebar')).toHaveAttribute('hidden');
  expect(screen.queryByRole('button', { name: 'Add Hero' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Show sidebar' })).toHaveAttribute('aria-expanded', 'false');
  unmount();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  expect(await screen.findByRole('button', { name: 'Show sidebar' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show sidebar' }));
  expect(document.getElementById('builder-sidebar')).not.toHaveAttribute('hidden');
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

const settingsPane = () => document.getElementById('builder-settings');
const sidebarHeadings = () => Array.from(document.getElementById('builder-sidebar')!.querySelectorAll('h3')).map((h) => h.textContent);
const STORE_SECTIONS = ['Publish', 'Pages', 'Navigation', 'Dashboard', 'Store Theme', 'Manage Products'];

test('narrow: the sidebar still ends with the library and settings render inline', async () => {
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  expect(sidebarHeadings()).toEqual([...STORE_SECTIONS, 'Add Component']);
  expect(settingsPane()).toBeNull();
  expect(screen.queryByRole('button', { name: /settings panel/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(document.querySelector('[data-block-panel]')).not.toBeNull();
  expect(document.querySelector('[data-settings-panel]')).toBeNull();
});

test('wide: the left pane holds only the library, and the right pane shows the store sections when nothing is selected', async () => {
  mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  const right = await waitFor(() => {
    const pane = settingsPane();
    expect(pane).not.toBeNull();
    return pane!;
  });
  expect(sidebarHeadings()).toEqual(['Add Component']);
  expect(document.getElementById('builder-sidebar')).toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
  for (const name of STORE_SECTIONS) {
    expect(within(right).getByRole('heading', { name, level: 3 })).toBeInTheDocument();
  }
  expect(right).not.toHaveAttribute('hidden');
  expect(screen.getByRole('button', { name: 'Hide settings panel' })).toHaveAttribute('aria-controls', 'builder-settings');
  expect(screen.getByRole('button', { name: 'Hide sidebar' })).toHaveAttribute('aria-controls', 'builder-sidebar');
  // Before any selection the settings slot already exists, hidden.
  expect(right.querySelector('[data-settings-slot]')).toHaveAttribute('hidden');
});

test('wide: selecting a block shows its settings in the right pane and hides the store sections; Close brings them back', async () => {
  mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await screen.findByRole('button', { name: 'Hide settings panel' });
  const right = settingsPane()!;
  const edit = screen.getByRole('button', { name: 'Edit text block' });
  await userEvent.click(edit);
  const settingsHeading = within(right).getByRole('heading', { name: 'Text block settings' });
  expect(settingsHeading).toHaveFocus();
  expect(document.querySelector('[data-block-panel]')).toBeNull();
  expect(within(right).queryByRole('heading', { name: 'Manage Products' })).not.toBeInTheDocument();
  // Publish stays pinned above the settings; the other sections give way.
  const publish = within(right).getByRole('heading', { name: 'Publish', level: 3 });
  expect(publish).toBeVisible();
  expect(publish.compareDocumentPosition(settingsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const name of STORE_SECTIONS.slice(1)) {
    expect(within(right).queryByRole('heading', { name, level: 3 })).not.toBeInTheDocument();
  }
  expect(within(right).getAllByRole('heading', { name: 'Publish', level: 3 })).toHaveLength(1);
  await userEvent.click(within(right).getByRole('button', { name: 'Close' }));
  expect(within(right).queryByRole('heading', { name: 'Text block settings' })).not.toBeInTheDocument();
  for (const name of STORE_SECTIONS) {
    expect(within(right).getByRole('heading', { name, level: 3 })).toBeVisible();
  }
  expect(screen.getByRole('button', { name: 'Hide settings panel' })).toHaveFocus();
  expect(edit).toHaveAttribute('aria-expanded', 'false');
});

test('wide: the right pane toggle hides it and the choice is remembered under its own key, independent of the left', async () => {
  mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  const { unmount } = render(<Home />);
  await userEvent.click(await screen.findByRole('button', { name: 'Hide settings panel' }));
  expect(settingsPane()).toHaveAttribute('hidden');
  expect(settingsPane()).toHaveClass('hidden');
  expect(screen.getByRole('button', { name: 'Show settings panel' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.getElementById('builder-sidebar')).not.toHaveAttribute('hidden');
  expect(window.localStorage.getItem(SETTINGS_COLLAPSED_STORAGE_KEY)).toBe('true');
  expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBeNull();
  unmount();
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  expect(await screen.findByRole('button', { name: 'Show settings panel' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Hide sidebar' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(document.getElementById('builder-sidebar')).toHaveAttribute('hidden');
  await userEvent.click(screen.getByRole('button', { name: 'Show settings panel' }));
  expect(settingsPane()).not.toHaveAttribute('hidden');
  expect(document.getElementById('builder-sidebar')).toHaveAttribute('hidden');
  expect(window.localStorage.getItem(SETTINGS_COLLAPSED_STORAGE_KEY)).toBe('false');
  expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true');
});

test('wide: switching page with a block selected clears the selection and shows all the store sections', async () => {
  mockWidth(true);
  const about: StorePage = { id: 'p-about', title: 'About', slug: 'about', components: [createComponent('HERO', 'h1', 0)] };
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], pages: [about] });
  render(<Home />);
  await screen.findByRole('button', { name: 'Hide settings panel' });
  const right = settingsPane()!;
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(within(right).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
  expect(within(right).queryByRole('heading', { name: 'Pages', level: 3 })).not.toBeInTheDocument();
  // The Pages section is hidden while a block is selected, so the page is switched with a
  // direct click on its (hidden, still mounted) button: the selection must clear anyway.
  fireEvent.click(within(right).getByRole('button', { name: 'About', hidden: true }));
  expect(screen.getByRole('heading', { name: 'Editing: About' })).toBeInTheDocument();
  expect(within(right).queryByRole('heading', { name: 'Hero block settings' })).not.toBeInTheDocument();
  expect(right.querySelector('[data-settings-slot]')).toHaveAttribute('hidden');
  for (const name of STORE_SECTIONS) {
    expect(within(right).getByRole('heading', { name, level: 3 })).toBeVisible();
  }
});

test('selection clears when the page changes', async () => {
  const about: StorePage = { id: 'p-about', title: 'About', slug: 'about', components: [createComponent('HERO', 'h1', 0)] };
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)], pages: [about] });
  render(<Home />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'About' }));
  expect(screen.getByRole('heading', { name: 'Editing: About' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('[data-block-panel]')).toBeNull();
});

test('selection clears when the selected block is deleted', async () => {
  mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0), createComponent('HERO', 'h1', 1)] });
  const { rerender } = render(<Home />);
  await screen.findByRole('button', { name: 'Hide settings panel' });
  const right = settingsPane()!;
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(within(right).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
  // The draft drops the block from outside the canvas (a save, a template).
  layout({ components: [createComponent('HERO', 'h1', 0)] });
  rerender(<Home />);
  expect(within(right).queryByRole('heading', { name: 'Text block settings' })).not.toBeInTheDocument();
  expect(within(right).getByRole('heading', { name: 'Manage Products' })).toBeInTheDocument();
  // Bringing the block back does not bring back a stale selection.
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0), createComponent('HERO', 'h1', 1)] });
  rerender(<Home />);
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'false');
  // Remove on the canvas clears it too.
  await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
  expect(within(right).getByRole('heading', { name: 'Hero block settings' })).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: 'Remove component' })[1]);
  expect(within(right).queryByRole('heading', { name: 'Hero block settings' })).not.toBeInTheDocument();
  expect(within(right).getByRole('heading', { name: 'Manage Products' })).toBeInTheDocument();
});

test('resizing from wide to narrow with a block selected keeps it selected and moves its settings inline', async () => {
  const media = mockWidth(true);
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await screen.findByRole('button', { name: 'Hide settings panel' });
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(within(settingsPane()!).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
  media.resize(false);
  expect(settingsPane()).toBeNull();
  expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('[data-block-panel]')).not.toBeNull();
  expect(sidebarHeadings()).toEqual([...STORE_SECTIONS, 'Add Component']);
  media.resize(true);
  expect(within(settingsPane()!).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
  expect(document.querySelector('[data-block-panel]')).toBeNull();
});

test('wide: Edit on a block reveals a collapsed settings pane and focuses its header; a library Add does not reopen it', async () => {
  mockWidth(true);
  window.localStorage.setItem(SETTINGS_COLLAPSED_STORAGE_KEY, 'true');
  layout({ components: [createComponent('TEXT_BLOCK', 't1', 0)] });
  render(<Home />);
  await screen.findByRole('button', { name: 'Show settings panel' });
  expect(settingsPane()).toHaveAttribute('hidden');
  await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
  expect(settingsPane()).not.toHaveAttribute('hidden');
  expect(within(settingsPane()!).getByRole('heading', { name: 'Text block settings' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Hide settings panel' })).toBeInTheDocument();
  // Collapse again, then add from the library: the owner's choice stands.
  await userEvent.click(screen.getByRole('button', { name: 'Hide settings panel' }));
  expect(settingsPane()).toHaveAttribute('hidden');
  await userEvent.click(screen.getByRole('button', { name: 'Add Hero' }));
  expect(settingsPane()).toHaveAttribute('hidden');
  expect(screen.getByRole('button', { name: 'Show settings panel' })).toBeInTheDocument();
});

// ---- Sample products ----

// A real template that carries sample products: Retail and its eight samples.
const withSamples = STORE_TEMPLATES.find((t) => t.id === 'retail')!;
const SAMPLES = withSamples.sampleProducts;

const existing: ProductDTO = { id: 'p1', name: 'Mug', description: null, priceAmount: 5, priceAssetCode: 'XLM', imageUrl: null, inventory: 3, lowStockThreshold: 1 };

const fetchMock = jest.fn();
const serverHas = (products: ProductDTO[]) =>
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ products }) });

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
  expect(fetchMock).toHaveBeenCalledWith(`/api/store/products?publicKey=${KEY}`);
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
  ['the answer has no product list', () => fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })],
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
  expect(fetchMock).toHaveBeenCalledTimes(1);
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

test('switching wallets while samples are being added stops adding them, and the owner is told', async () => {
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
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Added 1 of 8 sample products before you switched wallets. The rest were not added.'));
  expect(addProduct).toHaveBeenCalledTimes(1);
  expect(mockToast).not.toHaveBeenCalledWith(expect.stringMatching(/^Added \d+ sample/));
});

test('switching wallets while the server is being checked adds no samples, and the owner is told', async () => {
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
    answer({ ok: true, json: async () => ({ products: [] }) });
  });
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Sample products were not added because you switched wallets.'));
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

  test("disconnected and hydrated shows the landing page and the header's Connect wallet", () => {
    mockPublicKey = null;
    layout({});
    const { container } = render(<Home />);
    expect(landing(container)).not.toBeNull();
    expect(screen.getByRole('main')).not.toHaveAttribute('aria-busy');
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Connect wallet' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent('SoroCart: a store builder on the Stellar network.');
    expect(screen.queryByRole('heading', { name: /^Editing:/ })).not.toBeInTheDocument();
    // The old in-body title, button and hint are gone.
    expect(screen.queryByRole('button', { name: 'Connect Freighter Wallet' })).not.toBeInTheDocument();
    expect(screen.queryByText('Please connect your wallet to start building your store.')).not.toBeInTheDocument();
  });

  test('either Connect wallet calls connectFreighter once', async () => {
    mockPublicKey = null;
    layout({});
    render(<Home />);
    const buttons = screen.getAllByRole('button', { name: 'Connect wallet' });
    // The header's, the hero's and the closing band's.
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Connect wallet' }));
    expect(mockConnectFreighter).toHaveBeenCalledTimes(1);
    mockConnectFreighter.mockClear();
    await userEvent.click(within(screen.getByRole('main')).getAllByRole('button', { name: 'Connect wallet' })[0]);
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

  test('Disconnect from the header menu calls handleDisconnect', async () => {
    layout({});
    render(<Home />);
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Disconnect' }));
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

  test('after Disconnect focus lands on main', async () => {
    layout({});
    mockHandleDisconnect.mockImplementation(() => {
      mockPublicKey = null;
    });
    const { rerender } = render(<Home />);
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /GPAGET…AAAAAA/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Disconnect' }));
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
