import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { LinkPicker } from '@/components/builder/LinkPicker';
import { Canvas } from '@/components/builder/Canvas';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { StoreComponent, StorePage } from '@/types/store';
import { chooseOption } from './selectHelpers';

const pages: StorePage[] = [{ id: 'p1', title: 'About', slug: 'about', components: [] }];

test('typing in Hero title calls onChange with only that field changed', () => {
  const onChange = jest.fn();
  const hero = createComponent('HERO', 'h', 0);
  render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Brand new' } });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ ...hero, props: { ...hero.props, title: 'Brand new' } });
});

test('LinkPicker rejects javascript: and never passes it to onChange', async () => {
  const onChange = jest.fn();
  render(<LinkPicker value={null} pages={pages} onChange={onChange} />);
  await chooseOption('Link', 'Outside address');
  onChange.mockClear();
  await userEvent.type(screen.getByLabelText('Address'), 'javascript:alert(1)');
  expect(screen.getByText('Enter a full address starting with https:// or mailto:')).toBeInTheDocument();
  for (const call of onChange.mock.calls) expect(call[0]).toBeNull();
});

test('editing a valid address to an invalid one clears the link', async () => {
  const onChange = jest.fn();
  render(<LinkPicker value={{ kind: 'url', href: 'https://example.com' }} pages={pages} onChange={onChange} />);
  const input = screen.getByLabelText('Address');
  await userEvent.clear(input);
  await userEvent.type(input, 'javascript:alert(1)');
  expect(onChange).toHaveBeenLastCalledWith(null);
  for (const call of onChange.mock.calls) expect(JSON.stringify(call[0])).not.toContain('javascript');
  expect(screen.getByText('Enter a full address starting with https:// or mailto:')).toBeInTheDocument();
});

test('a link to a deleted page shows as unavailable and can be changed to No link', async () => {
  const onChange = jest.fn();
  render(<LinkPicker value={{ kind: 'page', pageId: 'gone' }} pages={pages} onChange={onChange} />);
  const select = screen.getByRole('combobox', { name: 'Link' });
  expect(select).toHaveTextContent('Unavailable page');
  await userEvent.click(select);
  expect(await screen.findByRole('option', { name: 'Unavailable page' })).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(screen.getByRole('option', { name: 'No link' }));
  expect(onChange).toHaveBeenLastCalledWith(null);
});

test('changing value from outside updates the picker', () => {
  const { rerender } = render(<LinkPicker value={{ kind: 'url', href: 'https://a.com' }} pages={pages} onChange={jest.fn()} />);
  expect(screen.getByLabelText('Address')).toHaveValue('https://a.com');
  rerender(<LinkPicker value={{ kind: 'page', pageId: 'p1' }} pages={pages} onChange={jest.fn()} />);
  expect(screen.getByRole('combobox', { name: 'Link' })).toHaveTextContent('About');
  expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
  rerender(<LinkPicker value={null} pages={pages} onChange={jest.fn()} />);
  expect(screen.getByRole('combobox', { name: 'Link' })).toHaveTextContent('No link');
});

test('LinkPicker lists Home and each page, and accepts a safe address', async () => {
  const onChange = jest.fn();
  render(<LinkPicker value={null} pages={pages} onChange={onChange} />);
  await userEvent.click(screen.getByRole('combobox', { name: 'Link' }));
  expect(await screen.findByRole('option', { name: 'Home' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'About' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('option', { name: 'About' }));
  expect(onChange).toHaveBeenLastCalledWith({ kind: 'page', pageId: 'p1' });
  await chooseOption('Link', 'Outside address');
  await userEvent.click(screen.getByLabelText('Address'));
  await userEvent.paste('https://example.com');
  expect(onChange).toHaveBeenLastCalledWith({ kind: 'url', href: 'https://example.com' });
  await chooseOption('Link', 'No link');
  expect(onChange).toHaveBeenLastCalledWith(null);
});

test('the product grid search option is a switch that reports its change', async () => {
  const onChange = jest.fn();
  const grid = createComponent('PRODUCT_GRID', 'g', 0);
  if (grid.type !== 'PRODUCT_GRID') throw new Error('unreachable');
  render(<BlockSettings component={grid} pages={pages} onChange={onChange} />);
  const toggle = screen.getByRole('switch', { name: 'Show search box' });
  expect(toggle).toHaveAttribute('aria-checked', String(grid.props.showSearch));
  await userEvent.click(toggle);
  expect(onChange).toHaveBeenCalledWith({ ...grid, props: { ...grid.props, showSearch: !grid.props.showSearch } });
});

test('hero alignment is chosen from a labelled select', async () => {
  const onChange = jest.fn();
  const hero = createComponent('HERO', 'h', 0);
  if (hero.type !== 'HERO') throw new Error('unreachable');
  render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
  await chooseOption('Alignment', 'Left');
  expect(onChange).toHaveBeenCalledWith({ ...hero, props: { ...hero.props, align: 'left' } });
});

test('hero with a label but no resolvable link shows a hint', () => {
  const hero = createComponent('HERO', 'h', 0);
  if (hero.type !== 'HERO') throw new Error('unreachable');
  const { rerender } = render(
    <BlockSettings component={{ ...hero, props: { ...hero.props, buttonLabel: 'Go' } }} pages={pages} onChange={jest.fn()} />,
  );
  expect(screen.getByText(/won.t show until you choose a link/i)).toBeInTheDocument();
  rerender(
    <BlockSettings
      component={{ ...hero, props: { ...hero.props, buttonLabel: 'Go', buttonLink: { kind: 'page', pageId: 'p1' } } }}
      pages={pages}
      onChange={jest.fn()}
    />,
  );
  expect(screen.queryByText(/won.t show until you choose a link/i)).not.toBeInTheDocument();
});

describe('every field has an associated label and a length limit', () => {
  const cases: Array<[string, StoreComponent, string[]]> = [
    ['HERO', createComponent('HERO', 'h', 0), ['Title', 'Subtitle', 'Button label', 'Link', 'Alignment']],
    ['TEXT_BLOCK', createComponent('TEXT_BLOCK', 't', 0), ['Heading', 'Text']],
    ['PRODUCT_GRID', createComponent('PRODUCT_GRID', 'g', 0), ['Heading', 'Show search box']],
    ['CONTACT_FORM', createComponent('CONTACT_FORM', 'c', 0), ['Heading', 'Intro']],
  ];
  test.each(cases)('%s', (_name, component, labels) => {
    const { container } = render(<BlockSettings component={component} pages={pages} onChange={jest.fn()} />);
    for (const label of labels) expect(screen.getByLabelText(label)).toBeInTheDocument();
    const ids = Array.from(container.querySelectorAll('[id]')).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const el of Array.from(container.querySelectorAll('input[type="text"], textarea'))) {
      expect(el).toHaveAttribute('maxlength');
    }
  });

  test('ids are unique across two blocks', () => {
    render(
      <>
        <BlockSettings component={createComponent('TEXT_BLOCK', 'a', 0)} pages={pages} onChange={jest.fn()} />
        <BlockSettings component={createComponent('TEXT_BLOCK', 'b', 1)} pages={pages} onChange={jest.fn()} />
      </>,
    );
    expect(screen.getAllByLabelText('Heading')).toHaveLength(2);
  });
});

function Harness({ initial }: { initial: StoreComponent[] }) {
  const [components, setComponents] = useState(initial);
  return (
    <Canvas
      publicKey="GABC"
      components={components}
      onChange={setComponents}
      theme={THEME_PRESETS[0].theme}
      pages={pages}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />
  );
}

describe('in the Canvas', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
  });

  test('typing keeps focus on the same field, including Space, and does not start a drag', async () => {
    render(<Harness initial={[createComponent('HERO', 'h', 0)]} />);
    await userEvent.click(screen.getByRole('button', { name: /^Edit .* block( \d+)?$/ }));
    const title = screen.getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'a b');
    expect(screen.getByLabelText('Title')).toBe(title);
    expect(title).toHaveFocus();
    expect(title).toHaveValue('a b');
    expect(screen.getByRole('heading', { name: 'a b' })).toBeInTheDocument();
    // dnd-kit announces a pickup in a live region; typing Space must not trigger it.
    expect(document.body).not.toHaveTextContent(/picked up/i);
  });

  test('each Edit button names its block', () => {
    render(<Harness initial={[createComponent('HERO', 'h', 0), createComponent('TEXT_BLOCK', 't', 1)]} />);
    expect(screen.getByRole('button', { name: 'Edit hero block' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit text block' })).toBeInTheDocument();
  });

  test('Edit toggles aria-expanded, only one block is open, and a new block starts open', async () => {
    render(<Harness initial={[createComponent('HERO', 'h', 0), createComponent('TEXT_BLOCK', 't', 1)]} />);
    const [e1, e2] = screen.getAllByRole('button', { name: /^Edit .* block( \d+)?$/ });
    expect(e1).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(e1);
    expect(e1).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(e2);
    expect(e1).toHaveAttribute('aria-expanded', 'false');
    expect(e2).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Add Contact Form' }));
    const edits = screen.getAllByRole('button', { name: /^Edit .* block( \d+)?$/ });
    expect(edits[2]).toHaveAttribute('aria-expanded', 'true');
    expect(edits[1]).toHaveAttribute('aria-expanded', 'false');
  });
});
