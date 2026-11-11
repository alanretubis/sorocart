import { useRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { StartingPoint, isEmptyDraft } from '@/components/builder/StartingPoint';
import { createComponent } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreDraft } from '@/types/store';
import type { StoreTemplate } from '@/lib/templates';
import type { ApplyOptions } from '@/components/builder/TemplatePicker';

// A test may append its own template to the list.
let mockExtra: StoreTemplate[] = [];
jest.mock('@/lib/templates', () => {
  const actual = jest.requireActual<typeof import('@/lib/templates')>('@/lib/templates');
  return {
    ...actual,
    get STORE_TEMPLATES() {
      return [...actual.STORE_TEMPLATES, ...mockExtra];
    },
  };
});
afterEach(() => {
  mockExtra = [];
});

// jsdom has no crypto.randomUUID; hand out distinct uuid-shaped ids.
let uuidCount = 0;
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCount).padStart(12, '0')}` },
    configurable: true,
  });
});

const empty: StoreDraft = { components: [], theme: DEFAULT_THEME, pages: [], navigation: null };
const withHome: StoreDraft = { ...empty, components: [createComponent('TEXT_BLOCK', 't1', 0)] };
const withPage: StoreDraft = { ...empty, pages: [{ id: 'p1', title: 'About', slug: 'about', components: [] }] };

jest.mock('sonner', () => ({ ...jest.requireActual('sonner'), toast: jest.fn() }));
const mockToast = jest.mocked(toast);
beforeEach(() => mockToast.mockClear());

// Stands in for the builder page: holds the draft, saves through updateDraft,
// and has an Editing heading that takes focus after a template is applied.
function Harness({
  initial,
  updateDraft,
  ready = true,
  canAddSamples,
  onOptions,
}: {
  initial: StoreDraft;
  updateDraft: (patch: Partial<StoreDraft>) => void;
  ready?: boolean;
  canAddSamples?: boolean;
  onOptions?: (options: ApplyOptions) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <StartingPoint
        ready={ready}
        isEmpty={isEmptyDraft(draft)}
        focusAfterApply={heading}
        canAddSamples={canAddSamples}
        onApply={(next, options) => {
          updateDraft(next);
          onOptions?.(options);
          setDraft(next);
        }}
      />
      <h3 ref={heading} tabIndex={-1}>Editing: Home</h3>
    </>
  );
}

test.each([
  ['an empty store', empty],
  ['a store with content', withHome],
])('when not ready (loading or load error), %s shows neither the picker nor Start from template', (_name, draft) => {
  const { container } = render(<StartingPoint ready={false} isEmpty={isEmptyDraft(draft)} onApply={jest.fn()} />);
  expect(container).toBeEmptyDOMElement();
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start from template' })).not.toBeInTheDocument();
});

test('applying from the empty picker focuses the given heading and toasts once', async () => {
  render(<Harness initial={empty} updateDraft={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toHaveFocus();
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(mockToast).toHaveBeenCalledWith('Template applied');
});

test('confirming in the dialog focuses the given heading, not the trigger, and toasts once', async () => {
  render(<Harness initial={withHome} updateDraft={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('button', { name: 'Replace store' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Editing: Home' })).toHaveFocus();
  expect(mockToast).toHaveBeenCalledTimes(1);
});

test('cancelling the dialog returns focus to Start from template and does not toast', async () => {
  render(<Harness initial={withHome} updateDraft={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Start from template' })).toHaveFocus();
  expect(mockToast).not.toHaveBeenCalled();
});

test('a store is empty only with no Home blocks and no extra pages', () => {
  expect(isEmptyDraft(empty)).toBe(true);
  expect(isEmptyDraft({ ...empty, navigation: { style: 'navbar', brand: 'B', links: [] } })).toBe(true);
  expect(isEmptyDraft(withHome)).toBe(false);
  expect(isEmptyDraft(withPage)).toBe(false);
});

test('an empty store shows the picker, and applying saves once and hides it', async () => {
  const updateDraft = jest.fn();
  render(<Harness initial={empty} updateDraft={updateDraft} />);
  expect(screen.getByRole('heading', { name: 'Choose a starting point' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /Marketplace/ })).toBeChecked();
  expect(screen.queryByRole('button', { name: 'Start from template' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  const saved: StoreDraft = updateDraft.mock.calls[0][0];
  expect(Object.keys(saved).sort()).toEqual(['components', 'navigation', 'pages', 'theme']);
  expect(saved.pages.map((p) => p.title)).toEqual(['Deals', 'Contact']);
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start from template' })).toBeInTheDocument();
});

test.each([
  ['Home blocks', withHome],
  ['an extra page', withPage],
])('a store with %s never shows the picker', (_name, draft) => {
  render(<Harness initial={draft} updateDraft={jest.fn()} />);
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start from template' })).toBeInTheDocument();
});

test('Start from template asks first, and Cancel changes nothing', async () => {
  const updateDraft = jest.fn();
  render(<Harness initial={withHome} updateDraft={updateDraft} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Replace your current store?' });
  expect(dialog).toHaveAccessibleDescription(/blocks, pages, navigation and theme/);
  expect(dialog).toHaveAccessibleDescription(/publish/i);
  expect(screen.getByRole('radio', { name: /Marketplace/ })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(updateDraft).not.toHaveBeenCalled();
});

test('Escape closes the replace dialog without saving', async () => {
  const updateDraft = jest.fn();
  render(<Harness initial={withHome} updateDraft={updateDraft} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(updateDraft).not.toHaveBeenCalled();
});

test('confirming the replacement saves the chosen template once', async () => {
  const updateDraft = jest.fn();
  render(<Harness initial={withHome} updateDraft={updateDraft} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Replace store' }));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  expect(updateDraft).toHaveBeenCalledWith(empty);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  // Blank leaves the store empty, so the picker shows again.
  expect(screen.getByRole('heading', { name: 'Choose a starting point' })).toBeInTheDocument();
});

test('confirming Marketplace replaces the store and the picker stays hidden', async () => {
  const updateDraft = jest.fn();
  render(<Harness initial={withHome} updateDraft={updateDraft} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('button', { name: 'Replace store' }));
  expect(updateDraft).toHaveBeenCalledTimes(1);
  const saved: StoreDraft = updateDraft.mock.calls[0][0];
  expect(saved.navigation?.style).toBe('header');
  expect(screen.queryByRole('heading', { name: 'Choose a starting point' })).not.toBeInTheDocument();
});

// A test-only template; its id is one no real template uses yet.
const withSamples: StoreTemplate = {
  id: 'cosmetics',
  name: 'Test clothing',
  description: 'A shop with samples.',
  category: 'fashion',
  thumbnail: null,
  sampleProducts: [
    { name: 'Sample: Shirt', description: 'A sample product.', priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 1 },
  ],
  build: () => ({ ...empty, components: [createComponent('TEXT_BLOCK', 'c1', 0)] }),
};

test('the empty picker passes the options through: no samples box for Blank', async () => {
  const onOptions = jest.fn();
  render(<Harness initial={empty} updateDraft={jest.fn()} canAddSamples onOptions={onOptions} />);
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  expect(screen.queryByRole('checkbox', { name: 'Add sample products' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onOptions).toHaveBeenCalledWith({ withSamples: false, samples: [] });
});

test.each([
  ['the empty picker', empty, 'Apply'],
  ['the replace dialog', withHome, 'Replace store'],
])('%s forwards canAddSamples, and a ticked box asks for samples', async (_name, initial, applyName) => {
  mockExtra = [withSamples];
  const onOptions = jest.fn();
  render(<Harness initial={initial} updateDraft={jest.fn()} canAddSamples onOptions={onOptions} />);
  if (initial !== empty) await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('radio', { name: /Test clothing/ }));
  expect(screen.getByRole('checkbox', { name: 'Add sample products' })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: applyName }));
  expect(onOptions).toHaveBeenCalledTimes(1);
  expect(onOptions).toHaveBeenCalledWith({ withSamples: true, samples: withSamples.sampleProducts });
});

test.each([
  ['the empty picker', empty],
  ['the replace dialog', withHome],
])('%s shows no samples box when canAddSamples is not given', async (_name, initial) => {
  mockExtra = [withSamples];
  render(<Harness initial={initial} updateDraft={jest.fn()} />);
  if (initial !== empty) await userEvent.click(screen.getByRole('button', { name: 'Start from template' }));
  await userEvent.click(screen.getByRole('radio', { name: /Test clothing/ }));
  expect(screen.queryByRole('checkbox', { name: 'Add sample products' })).not.toBeInTheDocument();
});
