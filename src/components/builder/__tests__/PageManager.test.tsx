import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PageManager } from '@/components/builder/PageManager';
import { DEFAULT_THEME } from '@/hooks/useStoreLayout';
import { HOME_PAGE_ID, MAX_PAGES, MAX_TITLE, createComponent } from '@/lib/storeContent';
import { StoreDraft, StorePage } from '@/types/store';

beforeAll(() => {
  // jsdom has no crypto.randomUUID
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
});

const page = (id: string, title: string, slug: string): StorePage => ({ id, title, slug, components: [] });

const makeDraft = (pages: StorePage[] = []): StoreDraft => ({
  components: [],
  theme: DEFAULT_THEME,
  pages,
  navigation: null,
});

const setup = (draft: StoreDraft, activePageId = HOME_PAGE_ID) => {
  const onSelect = jest.fn();
  const onChange = jest.fn();
  render(<PageManager draft={draft} activePageId={activePageId} onSelect={onSelect} onChange={onChange} />);
  return { onSelect, onChange };
};

const addPage = (title: string) => {
  fireEvent.change(screen.getByLabelText('New page title'), { target: { value: title } });
  fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
};

test('adding a page calls onChange with a generated slug and selects it', () => {
  const { onSelect, onChange } = setup(makeDraft());
  addPage('About Us');
  expect(onChange).toHaveBeenCalledWith({
    pages: [{ id: 'new-id', title: 'About Us', slug: 'about-us', components: [] }],
  });
  expect(onSelect).toHaveBeenCalledWith('new-id');
});

test('adding a page titled like an existing one gets a unique slug', () => {
  const { onChange } = setup(makeDraft([page('p1', 'About', 'about')]));
  addPage('About');
  const patch = onChange.mock.calls[0][0];
  expect(patch.pages.map((p: StorePage) => p.slug)).toEqual(['about', 'about-2']);
});

test('an empty title is not accepted on add', () => {
  const { onSelect, onChange } = setup(makeDraft());
  expect(screen.getByRole('button', { name: 'Add page' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('New page title'), { target: { value: '   ' } });
  expect(screen.getByRole('button', { name: 'Add page' })).toBeDisabled();
  fireEvent.submit(screen.getByLabelText('New page title').closest('form')!);
  expect(onChange).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});

test('the new page title field is limited to the title length', () => {
  setup(makeDraft());
  expect(screen.getByLabelText('New page title')).toHaveAttribute('maxLength', String(MAX_TITLE));
});

test('Add page is disabled with a message at the page limit', () => {
  const pages = Array.from({ length: MAX_PAGES }, (_, i) => page(`p${i}`, `P${i}`, `p${i}`));
  const { onChange } = setup(makeDraft(pages));
  fireEvent.change(screen.getByLabelText('New page title'), { target: { value: 'One more' } });
  expect(screen.getByRole('button', { name: 'Add page' })).toBeDisabled();
  expect(screen.getByText(`This store has reached the limit of ${MAX_PAGES} pages.`)).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test('selecting a page calls onSelect', () => {
  const { onSelect } = setup(makeDraft([page('p1', 'About', 'about')]));
  fireEvent.click(screen.getByRole('button', { name: 'About' }));
  expect(onSelect).toHaveBeenCalledWith('p1');
  fireEvent.click(screen.getByRole('button', { name: 'Home' }));
  expect(onSelect).toHaveBeenCalledWith(HOME_PAGE_ID);
});

test('renaming a page keeps its slug', () => {
  const { onChange } = setup(makeDraft([page('p1', 'About', 'about')]), 'p1');
  fireEvent.change(screen.getByLabelText('Page title'), { target: { value: 'Our story' } });
  expect(onChange).toHaveBeenCalledWith({ pages: [{ id: 'p1', title: 'Our story', slug: 'about', components: [] }] });
});

test('renaming to empty is not saved, shows a message, and reverts on blur', () => {
  const { onChange } = setup(makeDraft([page('p1', 'About', 'about')]), 'p1');
  const input = screen.getByLabelText('Page title');
  fireEvent.change(input, { target: { value: '  ' } });
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByText('A page needs a title.')).toBeInTheDocument();
  fireEvent.blur(input);
  expect(onChange).not.toHaveBeenCalled();
  expect(input).toHaveValue('About');
  expect(screen.queryByText('A page needs a title.')).not.toBeInTheDocument();
});

test('Home has no rename or delete control', () => {
  setup(makeDraft([page('p1', 'About', 'about')]), HOME_PAGE_ID);
  expect(screen.queryByLabelText('Page title')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
});

test('deleting opens a titled dialog; cancel changes nothing and returns focus to Delete', async () => {
  const { onChange, onSelect } = setup(makeDraft([page('p1', 'About', 'about')]), 'p1');
  const trigger = screen.getByRole('button', { name: 'Delete page' });
  await userEvent.click(trigger);
  expect(onChange).not.toHaveBeenCalled();
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete "About"?' });
  expect(dialog).toHaveTextContent('Its blocks and any links to it are removed.');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onChange).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('Escape cancels the delete dialog', async () => {
  const { onChange } = setup(makeDraft([page('p1', 'About', 'about')]), 'p1');
  await userEvent.click(screen.getByRole('button', { name: 'Delete page' }));
  await screen.findByRole('alertdialog');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

test('deleting uses removePage and returns selection to Home', async () => {
  const draft = makeDraft([page('p1', 'About', 'about')]);
  draft.components = [
    {
      ...createComponent('HERO', 'h1', 0),
      props: { title: 'Hi', subtitle: '', buttonLabel: 'Go', buttonLink: { kind: 'page', pageId: 'p1' }, align: 'center' },
    } as StoreDraft['components'][number],
  ];
  draft.navigation = { style: 'navbar', brand: '', links: [{ id: 'l1', label: 'About', target: { kind: 'page', pageId: 'p1' } }] };
  const { onChange, onSelect } = setup(draft, 'p1');
  await userEvent.click(screen.getByRole('button', { name: 'Delete page' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm delete' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  const patch = onChange.mock.calls[0][0];
  expect(patch.pages).toEqual([]);
  expect(patch.navigation.links).toEqual([]);
  expect(patch.components[0].props.buttonLink).toBeNull();
  expect(onSelect).toHaveBeenCalledWith(HOME_PAGE_ID);
});

// --- Reordering pages by dragging -------------------------------------------

const three = () => [page('p1', 'About', 'about'), page('p2', 'Shop', 'shop'), page('p3', 'FAQ', 'faq')];

const dragPage = async (title: string, keys: string[]) => {
  const user = userEvent.setup();
  screen.getByRole('button', { name: `Drag to reorder ${title}` }).focus();
  await user.keyboard(' ');
  for (const k of keys) await user.keyboard(k);
  await user.keyboard(' ');
};

test('every extra page has a drag handle; Home has none', () => {
  setup(makeDraft(three()));
  expect(screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'))).toEqual([
    'Drag to reorder About',
    'Drag to reorder Shop',
    'Drag to reorder FAQ',
  ]);
  expect(screen.queryByRole('button', { name: 'Drag to reorder Home' })).not.toBeInTheDocument();
});

test('dragging a page reorders pages and changes nothing else', async () => {
  const pages = three();
  const { onChange, onSelect } = setup(makeDraft(pages), 'p1');
  await dragPage('FAQ', ['{ArrowLeft}', '{ArrowLeft}']);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ pages: [pages[2], pages[0], pages[1]] });
  expect(onSelect).not.toHaveBeenCalled();
});

test('Home stays first and the active page stays selected after a reorder', async () => {
  function Harness() {
    const [draft, setDraft] = useState(makeDraft(three()));
    const [active, setActive] = useState('p2');
    return <PageManager draft={draft} activePageId={active} onSelect={setActive} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />;
  }
  render(<Harness />);
  await dragPage('Shop', ['{ArrowRight}']);
  const chips = screen.getAllByRole('button', { pressed: false }).concat(screen.getAllByRole('button', { pressed: true }));
  const order = screen
    .getAllByRole('button')
    .filter((b) => chips.includes(b))
    .map((b) => b.textContent);
  expect(order).toEqual(['Home', 'About', 'FAQ', 'Shop']);
  expect(screen.getByRole('button', { name: 'Shop' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByLabelText('Page title')).toHaveValue('Shop');
});
