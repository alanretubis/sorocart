import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TemplatePicker } from '@/components/builder/TemplatePicker';
import { STORE_TEMPLATES } from '@/lib/templates';
import type { StoreTemplate } from '@/lib/templates';
import { STARTER_MEDIA } from '@/lib/starterMedia';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreDraft } from '@/types/store';

// A test may hide some real templates through this mock, to reach a state the
// full list no longer has (an empty category). No fake templates are added.
let mockHide: readonly string[] = [];
jest.mock('@/lib/templates', () => {
  const actual = jest.requireActual<typeof import('@/lib/templates')>('@/lib/templates');
  return {
    ...actual,
    get STORE_TEMPLATES() {
      return actual.STORE_TEMPLATES.filter((t) => !mockHide.includes(t.id));
    },
  };
});
afterEach(() => {
  mockHide = [];
});

// jsdom has no crypto.randomUUID; hand out distinct uuid-shaped ids.
let uuidCount = 0;
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCount).padStart(12, '0')}` },
    configurable: true,
  });
});

// The draft a template builds, with ids replaced, to compare structure.
const shape = (d: StoreDraft) => JSON.parse(JSON.stringify(d).replace(/"[0-9a-f-]{36}"/g, '"ID"'));

const build = (id: string) => {
  const t = STORE_TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`missing ${id}`);
  return t.build(() => crypto.randomUUID());
};

const emptyDraft = (): StoreDraft => ({ components: [], theme: { ...DEFAULT_THEME }, pages: [], navigation: null });

const real = (id: string): StoreTemplate => {
  const t = STORE_TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`missing ${id}`);
  return t;
};

const ALL_IDS = ['marketplace', 'retail', 'clothing', 'cosmetics', 'sports', 'blank'];

const chips = () => screen.getByRole('group', { name: 'Template category' });
const chip = (name: string) => within(chips()).getByRole('button', { name });
const radioNames = () => screen.queryAllByRole('radio').map((r) => r.getAttribute('value'));
const sampleBox = () => screen.queryByRole('checkbox', { name: 'Add sample products' });

test('Marketplace is preselected and marked Recommended, Blank is offered', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const marketplace = screen.getByRole('radio', { name: /Marketplace/ });
  const blank = screen.getByRole('radio', { name: /Blank/ });
  expect(marketplace).toBeChecked();
  expect(blank).not.toBeChecked();
  expect(screen.getByLabelText(/Marketplace/)).toBe(marketplace);
  expect(marketplace).toHaveAccessibleName(/Recommended/);
  expect(blank).not.toHaveAccessibleName(/Recommended/);
});

test('the Marketplace description lists its sections', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const description = screen.getByRole('radio', { name: /Marketplace/ });
  for (const section of [/banner/i, /departments/i, /deals row/i, /featured products/i, /highlights/i, /Deals/, /Contact/, /header with product search/i]) {
    expect(description).toHaveAccessibleDescription(section);
  }
  expect(description).not.toHaveAccessibleDescription(/today's picks/i);
});

test('shows all six templates under All, and the status counts them', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  expect(radioNames()).toEqual(ALL_IDS);
  expect(screen.getByRole('status')).toHaveTextContent('6 templates');
});

test('a chip narrows the list and the status announces the count, singular and plural', async () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  expect(radioNames()).toEqual(ALL_IDS);
  expect(screen.getByRole('status')).toHaveTextContent('6 templates');
  await userEvent.click(chip('General'));
  expect(radioNames()).toEqual(['marketplace', 'retail']);
  expect(screen.getByRole('status')).toHaveTextContent(/^2 templates$/);
  await userEvent.click(chip('Fashion'));
  expect(radioNames()).toEqual(['clothing']);
  expect(screen.getByRole('status')).toHaveTextContent(/^1 template$/);
  await userEvent.click(chip('Beauty'));
  expect(radioNames()).toEqual(['cosmetics']);
  expect(screen.getByRole('status')).toHaveTextContent(/^1 template$/);
  await userEvent.click(chip('Sports'));
  expect(radioNames()).toEqual(['sports']);
  expect(screen.getByRole('status')).toHaveTextContent(/^1 template$/);
  await userEvent.click(chip('All'));
  expect(radioNames()).toEqual(ALL_IDS);
});

test('the picker lists six templates and the Fashion chip shows only Clothing; Blank shows only under All', async () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  expect(screen.queryAllByRole('radio')).toHaveLength(6);
  await userEvent.click(chip('Fashion'));
  expect(radioNames()).toEqual(['clothing']);
  for (const name of ['General', 'Fashion', 'Beauty', 'Sports']) {
    await userEvent.click(chip(name));
    expect(radioNames()).not.toContain('blank');
  }
});

test('chips are toggle buttons in a labelled group and exactly one is pressed', async () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const buttons = within(chips()).getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual(['All', 'General', 'Fashion', 'Beauty', 'Sports']);
  const pressed = () => buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
  for (const b of buttons) expect(b).toHaveAttribute('aria-pressed');
  expect(pressed()).toEqual(['All']);
  await userEvent.click(chip('Sports'));
  expect(pressed()).toEqual(['Sports']);
  await userEvent.click(chip('General'));
  expect(pressed()).toEqual(['General']);
});

// Every chip now has a template, so the empty state is reached by hiding the
// real Cosmetics template; it still guards a category added before its template.
test('an empty category says so instead of showing an empty grid, and nothing can be applied', async () => {
  mockHide = ['cosmetics'];
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  await userEvent.click(chip('Beauty'));
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  expect(screen.getByRole('status')).toHaveTextContent('No templates here yet.');
  const apply = screen.getByRole('button', { name: 'Apply' });
  expect(apply).toBeDisabled();
  await userEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
});

test('a card shows its thumbnail as a decorative picture; Blank has none', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const marketplaceCard = screen.getByRole('radio', { name: /Marketplace/ }).closest('[data-template-card]');
  const blankCard = screen.getByRole('radio', { name: /Blank/ }).closest('[data-template-card]');
  if (!(marketplaceCard instanceof HTMLElement) || !(blankCard instanceof HTMLElement)) throw new Error('missing card');
  const img = marketplaceCard.querySelector('img');
  expect(img).toHaveAttribute('src', STARTER_MEDIA.marketplace.thumb);
  expect(img).toHaveAttribute('alt', '');
  expect(img).toHaveAttribute('width');
  expect(img).toHaveAttribute('height');
  expect(blankCard.querySelector('img')).toBeNull();
});

test('Marketplace is chosen by default, offers its samples ticked, and Apply passes its draft and its samples', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} canAddSamples />);
  expect(sampleBox()).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(shape(onApply.mock.calls[0][0])).toEqual(shape(build('marketplace')));
  const marketplace = STORE_TEMPLATES.find((t) => t.id === 'marketplace');
  expect(marketplace?.sampleProducts).toHaveLength(8);
  expect(onApply.mock.calls[0][1]).toEqual({ withSamples: true, samples: marketplace?.sampleProducts });
});

test('Blank has no samples box, and Apply passes {withSamples: false}', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} canAddSamples />);
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  expect(sampleBox()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledWith(emptyDraft(), { withSamples: false, samples: [] });
});

// The applied draft, with ids replaced, and the options passed with it.
const applied = (onApply: jest.Mock) => [shape(onApply.mock.calls[0][0]), onApply.mock.calls[0][1]];

test('the sample checkbox is hidden when canAddSamples is false, even for a template with samples', async () => {
  const retail = real('retail');
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  expect(sampleBox()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(applied(onApply)).toEqual([shape(build('retail')), { withSamples: false, samples: retail.sampleProducts }]);
});

test('the sample checkbox is hidden when the chosen template has no samples, and ticked by default when it has', async () => {
  const retail = real('retail');
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} canAddSamples />);
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  expect(sampleBox()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  expect(sampleBox()).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(applied(onApply)).toEqual([shape(build('retail')), { withSamples: true, samples: retail.sampleProducts }]);
  // Choosing a template without samples hides the box again.
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  expect(sampleBox()).not.toBeInTheDocument();
});

test('the sample checkbox is described by a hint that samples are added straight away', async () => {
  render(<TemplatePicker onApply={jest.fn()} canAddSamples />);
  const box = sampleBox();
  if (!box) throw new Error('missing checkbox');
  const hint = 'Sample products are added to your store straight away and show on a published store. Remove them any time in Manage Products.';
  expect(screen.getByText(hint)).toBeInTheDocument();
  expect(box).toHaveAccessibleDescription(hint);
  const ids = (box.getAttribute('aria-describedby') ?? '').split(' ');
  expect(ids).toContain(screen.getByText(hint).id);
});

test('unticking passes withSamples: false', async () => {
  const retail = real('retail');
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} canAddSamples />);
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  const box = sampleBox();
  if (!box) throw new Error('missing checkbox');
  await userEvent.click(box);
  expect(box).not.toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(applied(onApply)).toEqual([shape(build('retail')), { withSamples: false, samples: retail.sampleProducts }]);
});

test('the sample checkbox is ticked again after switching to another template with samples', async () => {
  const sports = real('sports');
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} canAddSamples />);
  await userEvent.click(screen.getByRole('radio', { name: /^Clothing/ }));
  await userEvent.click(sampleBox()!);
  expect(sampleBox()).not.toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: /^Sports/ }));
  expect(sampleBox()).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(applied(onApply)).toEqual([shape(build('sports')), { withSamples: true, samples: sports.sampleProducts }]);
});

test('arrow keys move between cards, and Apply builds the one chosen', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  screen.getByRole('radio', { name: /Marketplace/ }).focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('radio', { name: /^Retail/ })).toBeChecked();
  expect(screen.getByRole('radio', { name: /^Retail/ })).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}');
  expect(screen.getByRole('radio', { name: /Marketplace/ })).toBeChecked();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}');
  expect(screen.getByRole('radio', { name: /Blank/ })).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply).toHaveBeenCalledWith(build('blank'), { withSamples: false, samples: [] });
});

test('a chip that hides the chosen card chooses the first visible one; a chip that keeps it keeps it', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  await userEvent.click(chip('General'));
  expect(screen.getByRole('radio', { name: /Marketplace/ })).toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: /^Retail/ }));
  await userEvent.click(chip('All'));
  expect(screen.getByRole('radio', { name: /^Retail/ })).toBeChecked();
  await userEvent.click(chip('Fashion'));
  expect(screen.getByRole('radio', { name: /^Clothing/ })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(shape(onApply.mock.calls[0][0])).toEqual(shape(build('clothing')));
  const real = STORE_TEMPLATES.find((t) => t.id === 'clothing');
  expect(onApply.mock.calls[0][1]).toEqual({ withSamples: false, samples: real?.sampleProducts });
});

test('an empty chip and back keeps a choice that is visible again', async () => {
  mockHide = ['sports'];
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  await userEvent.click(screen.getByRole('radio', { name: /Blank/ }));
  await userEvent.click(chip('Sports'));
  expect(screen.getByRole('status')).toHaveTextContent('No templates here yet.');
  await userEvent.click(chip('All'));
  expect(screen.getByRole('radio', { name: /Blank/ })).toBeChecked();
});

test('a disabled picker does not apply', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} disabled />);
  const apply = screen.getByRole('button', { name: 'Apply' });
  expect(apply).toBeDisabled();
  await userEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
});
