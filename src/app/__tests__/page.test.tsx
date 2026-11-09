import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import Home from '@/app/page';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { createComponent } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreComponent, StoreDraft, StorePage } from '@/types/store';

const KEY = 'GPAGETEST' + 'A'.repeat(47);

jest.mock('sonner', () => ({ ...jest.requireActual('sonner'), toast: jest.fn() }));
jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: 'GPAGETEST' + 'A'.repeat(47), isConnected: true });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null }),
}));
jest.mock('@/hooks/useProducts', () => ({
  useProducts: () => ({ products: [], isLoading: false, addProduct: jest.fn(), removeProduct: jest.fn() }),
}));
jest.mock('@/hooks/useContactSubmissionCount', () => ({
  useContactSubmissionCount: () => ({ count: 0, isLoading: false }),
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
    retryLoad: jest.fn(),
  });
};

beforeEach(() => {
  mockLayout.mockReset();
  mockToast.mockClear();
});

const noStartingPoint = () => {
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start from template' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
};

test('while the draft loads, neither the picker nor Start from template shows', () => {
  layout({ isLoading: true });
  render(<Home />);
  expect(screen.getByText(KEY.slice(0, 6), { exact: false })).toBeInTheDocument();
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
