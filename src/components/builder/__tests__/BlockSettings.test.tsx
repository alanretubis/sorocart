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

describe.each(['IMAGE', 'HERO'] as const)('%s starter image settings', (type) => {
  test('applies only imageUrl and preserves authored properties', async () => {
    const original = createComponent(type, 'picker-block', 0);
    const component = original.type === 'IMAGE'
      ? { ...original, props: { ...original.props, alt: 'Authored description', caption: 'My caption', aspect: '4:3' as const } }
      : original;
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={pages} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Choose starter image' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Clothing — product 1 — shirt' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Use image' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...component, props: { ...component.props, imageUrl: '/media/clothing/product-1.svg' } });
  });

  test('cancellation emits nothing, manual addresses and clearing retain existing behavior', async () => {
    const original = createComponent(type, 'picker-block', 0);
    if (original.type !== 'IMAGE' && original.type !== 'HERO') throw new Error('expected image settings');
    const component = { ...original, props: { ...original.props, imageUrl: '/media/sports/hero.svg' } } as StoreComponent;
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={pages} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Choose starter image' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Clothing — product 1 — shirt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    const address = screen.getByLabelText(type === 'IMAGE' ? 'Image address' : 'Background image address');
    fireEvent.change(address, { target: { value: 'https://example.com/picture.png' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...component, props: { ...component.props, imageUrl: 'https://example.com/picture.png' } });
    // The saved component has a nonempty bundled address, so clearing exercises
    // Image's empty string and Hero's omitted optional property.
    const withoutImage = Object.fromEntries(Object.entries(component.props).filter(([key]) => key !== 'imageUrl'));
    // Image has a required string; Hero omits the optional property.
    fireEvent.change(address, { target: { value: ' ' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...component, props: type === 'IMAGE' ? { ...component.props, imageUrl: '' } : withoutImage });
  });

  test('switching block resets the picker in the actual settings integration', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<BlockSettings component={createComponent(type, 'first', 0)} pages={pages} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Choose starter image' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Sports — hero — ball' }));
    rerender(<BlockSettings component={createComponent(type, 'second', 1)} pages={pages} onChange={onChange} />);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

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
    ['PRODUCT_GRID', createComponent('PRODUCT_GRID', 'g', 0), ['Heading', 'Show search box', 'Columns']],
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

describe('Layout tab', () => {
  const openLayout = async () => userEvent.click(screen.getByRole('tab', { name: 'Layout' }));
  const withLayout = (c: StoreComponent, layout: NonNullable<StoreComponent['layout']>): StoreComponent => ({ ...c, layout });
  const blocks: Array<[string, StoreComponent]> = [
    ['HERO', createComponent('HERO', 'h', 0)],
    ['TEXT_BLOCK', createComponent('TEXT_BLOCK', 't', 0)],
    ['PRODUCT_GRID', createComponent('PRODUCT_GRID', 'g', 0)],
    ['CONTACT_FORM', createComponent('CONTACT_FORM', 'c', 0)],
  ];

  test('has Content and Layout tabs, Content first', () => {
    render(<BlockSettings component={blocks[0][1]} pages={pages} onChange={jest.fn()} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Content', 'Layout']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Title')).toBeVisible();
  });

  test('shows width, height, padding, corners and background controls', async () => {
    render(<BlockSettings component={blocks[0][1]} pages={pages} onChange={jest.fn()} />);
    await openLayout();
    expect(screen.getByRole('combobox', { name: 'Width' })).toHaveTextContent('Full width (12 of 12)');
    await userEvent.click(screen.getByRole('combobox', { name: 'Width' }));
    for (const name of ['Quarter (3 of 12)', 'Third (4 of 12)', 'Half (6 of 12)', 'Two thirds (8 of 12)', 'Three quarters (9 of 12)', 'Full width (12 of 12)']) {
      expect(await screen.findByRole('option', { name })).toBeInTheDocument();
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('combobox', { name: 'Minimum height' })).toHaveTextContent('Auto');
    expect(screen.getByRole('combobox', { name: 'Padding' })).toHaveTextContent('Block default');
    expect(screen.getByRole('combobox', { name: 'Corners' })).toHaveTextContent('Block default');
    expect(screen.getByLabelText('Background colour')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear background colour' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset layout' })).toBeDisabled();
  });

  test.each(blocks)('a width change works on %s', async (_n, block) => {
    const onChange = jest.fn();
    render(<BlockSettings component={block} pages={pages} onChange={onChange} />);
    await openLayout();
    await chooseOption('Width', 'Half (6 of 12)');
    expect(onChange).toHaveBeenCalledWith({ ...block, layout: { span: 6, minHeight: 'auto', padding: 'default', background: null, corners: 'default' } });
  });

  test('every select reports its own field', async () => {
    const onChange = jest.fn();
    render(<BlockSettings component={blocks[1][1]} pages={pages} onChange={onChange} />);
    await openLayout();
    await chooseOption('Minimum height', 'Large');
    expect(onChange.mock.lastCall[0].layout.minHeight).toBe('lg');
    await chooseOption('Padding', 'Spacious');
    expect(onChange.mock.lastCall[0].layout.padding).toBe('spacious');
    await chooseOption('Corners', 'Rounded');
    expect(onChange.mock.lastCall[0].layout.corners).toBe('rounded');
  });

  test('setting everything back to defaults omits the layout key', async () => {
    const onChange = jest.fn();
    const hero = withLayout(blocks[0][1], { span: 6, minHeight: 'auto', padding: 'default', background: null, corners: 'default' });
    render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
    await openLayout();
    await chooseOption('Width', 'Full width (12 of 12)');
    const result = onChange.mock.lastCall[0];
    expect('layout' in result).toBe(false);
    expect(result).toEqual(blocks[0][1]);
  });

  test('an invalid background shows an error and does not call onChange; a valid one does', async () => {
    const onChange = jest.fn();
    render(<BlockSettings component={blocks[0][1]} pages={pages} onChange={onChange} />);
    await openLayout();
    const input = screen.getByLabelText('Background colour');
    await userEvent.type(input, '#12');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(input).toHaveValue('#12');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.type(input, '3456');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall[0].layout.background).toBe('#123456');
  });

  test('accepts an uppercase colour and the native picker', async () => {
    const onChange = jest.fn();
    render(<BlockSettings component={blocks[0][1]} pages={pages} onChange={onChange} />);
    await openLayout();
    await userEvent.type(screen.getByLabelText('Background colour'), '#1A2B3C');
    expect(onChange.mock.lastCall[0].layout.background).toBe('#1A2B3C');
    fireEvent.change(screen.getByLabelText('Background colour picker'), { target: { value: '#00ff00' } });
    expect(onChange.mock.lastCall[0].layout.background).toBe('#00ff00');
    expect(screen.getByLabelText('Background colour')).toHaveValue('#00ff00');
  });

  test('Clear removes the background and, when nothing else is set, the layout key', async () => {
    const onChange = jest.fn();
    const hero = withLayout(blocks[0][1], { span: 12, minHeight: 'auto', padding: 'default', background: '#1a2b3c', corners: 'default' });
    render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
    await openLayout();
    expect(screen.getByLabelText('Background colour')).toHaveValue('#1a2b3c');
    await userEvent.click(screen.getByRole('button', { name: 'Clear background colour' }));
    expect('layout' in onChange.mock.lastCall[0]).toBe(false);
    expect(screen.getByLabelText('Background colour')).toHaveValue('');
  });

  test('Reset layout restores defaults', async () => {
    const onChange = jest.fn();
    const hero = withLayout(blocks[0][1], { span: 4, minHeight: 'lg', padding: 'none', background: '#1a2b3c', corners: 'square' });
    render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
    await openLayout();
    await userEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect('layout' in onChange.mock.lastCall[0]).toBe(false);
    expect(onChange.mock.lastCall[0]).toEqual(blocks[0][1]);
  });

  test('switching tabs keeps Content values and the same input elements', async () => {
    render(<Harness initial={[createComponent('HERO', 'h', 0)]} />);
    await userEvent.click(screen.getByRole('button', { name: /^Edit .* block( \d+)?$/ }));
    const title = screen.getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Kept');
    await userEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    expect(title).not.toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Content' }));
    expect(screen.getByLabelText('Title')).toBe(title);
    expect(title).toHaveValue('Kept');
    await userEvent.type(title, '!');
    expect(title).toHaveFocus();
    expect(title).toHaveValue('Kept!');
  });
});

describe('product grid columns', () => {
  const grid = () => {
    const g = createComponent('PRODUCT_GRID', 'g', 0);
    if (g.type !== 'PRODUCT_GRID') throw new Error('unreachable');
    return g;
  };

  test('the Content tab has a Columns select with Default and 2 to 5', async () => {
    render(<BlockSettings component={grid()} pages={pages} onChange={jest.fn()} />);
    const trigger = screen.getByRole('combobox', { name: 'Columns' });
    expect(trigger).toHaveTextContent('Default');
    await userEvent.click(trigger);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Default', '2 columns', '3 columns', '4 columns', '5 columns']);
  });

  test('choosing 4 columns reports props.columns 4', async () => {
    const onChange = jest.fn();
    const g = grid();
    render(<BlockSettings component={g} pages={pages} onChange={onChange} />);
    await chooseOption('Columns', '4 columns');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...g, props: { ...g.props, columns: 4 } });
  });

  test('choosing Default removes the key', async () => {
    const onChange = jest.fn();
    const g = grid();
    const withColumns = { ...g, props: { ...g.props, columns: 5 as const } };
    render(<BlockSettings component={withColumns} pages={pages} onChange={onChange} />);
    expect(screen.getByRole('combobox', { name: 'Columns' })).toHaveTextContent('5 columns');
    await chooseOption('Columns', 'Default');
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0];
    expect(next).toEqual(g);
    expect('columns' in next.props).toBe(false);
  });
});

describe('image controls', () => {
  test('the hero settings edit the background image address', () => {
    const onChange = jest.fn();
    const hero = createComponent('HERO', 'h', 0);
    if (hero.type !== 'HERO') throw new Error('expected a hero block');
    const { rerender } = render(<BlockSettings component={hero} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Background image address'), { target: { value: 'https://images.test/a.png' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...hero, props: { ...hero.props, imageUrl: 'https://images.test/a.png' } });

    const withImage = { ...hero, props: { ...hero.props, imageUrl: 'https://images.test/a.png' } };
    rerender(<BlockSettings component={withImage} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Background image address'), { target: { value: '' } });
    const cleared = onChange.mock.calls[onChange.mock.calls.length - 1][0] as StoreComponent;
    expect(cleared.type === 'HERO' && 'imageUrl' in cleared.props).toBe(false);
  });

  test('a whitespace-only hero address removes the key', () => {
    const onChange = jest.fn();
    const hero = createComponent('HERO', 'h', 0);
    if (hero.type !== 'HERO') throw new Error('expected a hero block');
    const withImage = { ...hero, props: { ...hero.props, imageUrl: 'https://images.test/a.png' } };
    render(<BlockSettings component={withImage} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Background image address'), { target: { value: '   ' } });
    const next = onChange.mock.calls[0][0] as StoreComponent;
    expect(next.type === 'HERO' && 'imageUrl' in next.props).toBe(false);
  });

  test('the image settings edit address, alt text, caption and aspect', async () => {
    const onChange = jest.fn();
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    render(<BlockSettings component={image} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Image address'), { target: { value: 'https://images.test/b.png' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...image, props: { ...image.props, imageUrl: 'https://images.test/b.png' } });
    fireEvent.change(screen.getByLabelText('Alt text'), { target: { value: 'A cat' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...image, props: { ...image.props, alt: 'A cat' } });
    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Sleepy' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...image, props: { ...image.props, caption: 'Sleepy' } });
    await chooseOption('Aspect ratio', 'Wide (16:9)');
    expect(onChange).toHaveBeenLastCalledWith({ ...image, props: { ...image.props, aspect: '16:9' } });
  });

  test('a whitespace-only image address is stored as empty', () => {
    const onChange = jest.fn();
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    const withImage = { ...image, props: { ...image.props, imageUrl: 'https://images.test/b.png' } };
    render(<BlockSettings component={withImage} pages={pages} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Image address'), { target: { value: '  ' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...withImage, props: { ...withImage.props, imageUrl: '' } });
  });

  test('an address that is not a valid https/http address shows a hint once the field is left', () => {
    const onChange = jest.fn();
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    const { rerender } = render(<BlockSettings component={image} pages={pages} onChange={onChange} />);
    const input = screen.getByLabelText('Image address');
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'javascript:alert(1)' } });
    // The value is still saved, so the owner sees the server's refusal.
    expect(onChange).toHaveBeenLastCalledWith({ ...image, props: { ...image.props, imageUrl: 'javascript:alert(1)' } });
    rerender(<BlockSettings component={{ ...image, props: { ...image.props, imageUrl: 'javascript:alert(1)' } }} pages={pages} onChange={onChange} />);
    // The field is marked invalid at once, but nothing is announced while the owner is still typing.
    expect(screen.getByLabelText('Image address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.blur(screen.getByLabelText('Image address'));
    expect(screen.getByRole('alert')).toHaveTextContent('Use an address that starts with https://');
  });

  test('a half-typed address is not announced as an error while typing', () => {
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    render(<BlockSettings component={{ ...image, props: { ...image.props, imageUrl: 'ht' } }} pages={pages} onChange={jest.fn()} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('the hint goes away once the address is valid', () => {
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    const { rerender } = render(<BlockSettings component={{ ...image, props: { ...image.props, imageUrl: 'ht' } }} pages={pages} onChange={jest.fn()} />);
    fireEvent.blur(screen.getByLabelText('Image address'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(<BlockSettings component={{ ...image, props: { ...image.props, imageUrl: 'https://images.test/a.png' } }} pages={pages} onChange={jest.fn()} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('an image with an address but no alt text gets a nudge, tied to the field', () => {
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    const withAddress = { ...image, props: { ...image.props, imageUrl: 'https://images.test/a.png' } };
    const { rerender } = render(<BlockSettings component={withAddress} pages={pages} onChange={jest.fn()} />);
    const hint = screen.getByText(/Describe the image for people who can.t see it/);
    expect(screen.getByLabelText('Alt text')).toHaveAttribute('aria-describedby', hint.id);
    rerender(<BlockSettings component={{ ...withAddress, props: { ...withAddress.props, alt: 'A red mug' } }} pages={pages} onChange={jest.fn()} />);
    expect(screen.queryByText(/Describe the image for people who can.t see it/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Alt text')).not.toHaveAttribute('aria-describedby');
  });

  test('no nudge before there is an address', () => {
    const image = createComponent('IMAGE', 'i', 0);
    if (image.type !== 'IMAGE') throw new Error('expected an image block');
    render(<BlockSettings component={image} pages={pages} onChange={jest.fn()} />);
    expect(screen.queryByText(/Describe the image/)).not.toBeInTheDocument();
  });
});
