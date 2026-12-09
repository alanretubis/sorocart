import { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Active, DndContextProps, DragEndEvent, Over } from '@dnd-kit/core';
import { Canvas } from '@/components/builder/Canvas';
import { ComponentPalette } from '@/components/builder/ComponentPalette';
import { LIBRARY } from '@/lib/componentLibrary';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent, MAX_BLOCKS } from '@/lib/storeContent';
import { ComponentType, StoreComponent } from '@/types/store';

// Pointer drags cannot be simulated reliably in jsdom (there is no layout), so
// these tests stand in for dnd-kit's sensors: the canvas's real DndContext is
// rendered, and its own drag handlers are called with the events a drop
// produces. Pointer behaviour is checked in a real browser.
let mockDnd: DndContextProps | null = null;
jest.mock('@dnd-kit/core', () => {
  const actual = jest.requireActual('@dnd-kit/core');
  const React = jest.requireActual('react');
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      mockDnd = props;
      return React.createElement(actual.DndContext, props);
    },
  };
});

beforeAll(() => {
  // jsdom has no crypto.randomUUID
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
});
beforeEach(() => {
  mockDnd = null;
});

const theme = THEME_PRESETS[0].theme;
const blocks = (n: number) => Array.from({ length: n }, (_, i) => createComponent('TEXT_BLOCK', `b${i}`, i));
const ids = (cs: StoreComponent[]) => cs.map((c) => c.id);

const renderCanvas = (components: StoreComponent[], onChange = jest.fn()) => {
  render(<Canvas publicKey="GABC" components={components} onChange={onChange} theme={theme} pages={[]} isLoading={false} products={[]} productsLoading={false} />);
  return onChange;
};

function Harness({ initial, spy }: { initial: StoreComponent[]; spy: (cs: StoreComponent[]) => void }) {
  const [components, setComponents] = useState(initial);
  return (
    <Canvas
      publicKey="GABC"
      components={components}
      onChange={(cs) => {
        spy(cs);
        setComponents(cs);
      }}
      theme={theme}
      pages={[]}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />
  );
}

const noRect = { current: { initial: null, translated: null } };
const paletteActive = (type: ComponentType): Active => ({ id: `palette-${type}`, data: { current: { kind: 'palette', type } }, rect: noRect });
const blockActive = (id: string): Active => ({ id, data: { current: undefined }, rect: noRect });
const overId = (id: string): Over => ({
  id,
  rect: { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 },
  disabled: false,
  data: { current: undefined },
});
const ended = (active: Active, over: Over | null): DragEndEvent => ({ active, over, collisions: null, delta: { x: 0, y: 0 } });

const dnd = (): DndContextProps => {
  if (!mockDnd) throw new Error('the canvas rendered no DndContext');
  return mockDnd;
};
const drop = (active: Active, over: Over | null) =>
  act(() => {
    dnd().onDragStart?.({ active });
    dnd().onDragEnd?.(ended(active, over));
  });

const PALETTE = [
  ['Hero', 'Add Hero'],
  ['Product Grid', 'Add Product Grid'],
  ['Text Block', 'Add Text Block'],
  ['Contact Form', 'Add Contact Form'],
];

test('each palette item is draggable and keeps its Add button', () => {
  const onChange = renderCanvas(blocks(1));
  for (const [name, add] of PALETTE) {
    const grip = screen.getByRole('button', { name: `Drag ${name} onto the canvas` });
    expect(grip).toHaveAttribute('aria-roledescription', 'draggable');
    expect(grip).toBeEnabled();
    expect(screen.getByRole('button', { name: add })).toBeEnabled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Add Hero' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'new-id']);
});

test('dropping Hero over the second block inserts a hero before it, opens it and saves once', () => {
  const spy = jest.fn();
  render(<Harness initial={blocks(3)} spy={spy} />);
  drop(paletteActive('HERO'), overId('b1'));
  expect(spy).toHaveBeenCalledTimes(1);
  const next: StoreComponent[] = spy.mock.calls[0][0];
  expect(ids(next)).toEqual(['b0', 'new-id', 'b1', 'b2']);
  expect(next[1]).toEqual(createComponent('HERO', 'new-id', 1));
  expect(screen.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByLabelText('Title')).toHaveValue('New Hero Title');
});

test('dropping on the empty canvas of a new page adds the block', () => {
  const onChange = renderCanvas([]);
  expect(screen.getByText(/Drag a block here/)).toBeInTheDocument();
  drop(paletteActive('CONTACT_FORM'), overId('canvas-end'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][0]).toEqual([createComponent('CONTACT_FORM', 'new-id', 0)]);
});

test('dropping on the canvas below the blocks appends', () => {
  const onChange = renderCanvas(blocks(2));
  drop(paletteActive('PRODUCT_GRID'), overId('canvas-end'));
  expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'b1', 'new-id']);
  expect(onChange.mock.calls[0][0][2]).toEqual(createComponent('PRODUCT_GRID', 'new-id', 2));
});

test('dropping a palette item outside the canvas changes nothing', () => {
  const onChange = renderCanvas(blocks(2));
  drop(paletteActive('HERO'), null);
  expect(onChange).not.toHaveBeenCalled();
});

test('at the block limit dragging is disabled and a drop is refused', () => {
  const onChange = renderCanvas(blocks(MAX_BLOCKS));
  for (const [name] of PALETTE) expect(screen.getByRole('button', { name: `Drag ${name} onto the canvas` })).toBeDisabled();
  drop(paletteActive('HERO'), overId('b1'));
  drop(paletteActive('HERO'), overId('canvas-end'));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByText(`This page has reached the limit of ${MAX_BLOCKS} blocks.`)).toBeInTheDocument();
});

test('palette grips are pointer-only: out of the tab order, no keyboard pickup, and Add is the keyboard path', async () => {
  const user = userEvent.setup();
  const onChange = renderCanvas(blocks(2));
  const grip = screen.getByRole('button', { name: 'Drag Hero onto the canvas' });
  expect(grip).toHaveAttribute('tabindex', '-1');
  expect(grip).not.toHaveAttribute('aria-describedby');
  grip.focus();
  await user.keyboard(' ');
  await user.keyboard('{Enter}');
  expect(document.querySelector('[data-palette-overlay]')).toBeNull();
  expect(document.body).not.toHaveTextContent(/picked up/i);
  expect(onChange).not.toHaveBeenCalled();
  // Tabbing from the start reaches Add Hero without stopping on its grip.
  document.body.focus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Add Hero' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'b1', 'new-id']);
});

test('a pointer drag that starts while a block is lifted by keyboard drops from the saved order', async () => {
  const user = userEvent.setup();
  const spy = jest.fn();
  render(<Harness initial={blocks(3)} spy={spy} />);
  screen.getByRole('button', { name: 'Drag to reorder text block 1' }).focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  drop(blockActive('b0'), overId('b2'));
  expect(spy).toHaveBeenCalledTimes(1);
  expect(ids(spy.mock.calls[0][0])).toEqual(['b1', 'b2', 'b0']);
  expect(document.querySelector('[data-lifted]')).toBeNull();
  const grips = screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'));
  expect(grips).toEqual(['Drag to reorder text block 1', 'Drag to reorder text block 2', 'Drag to reorder text block 3']);
});

test('a block dropped on the canvas end moves to the end', () => {
  const onChange = renderCanvas(blocks(3));
  drop(blockActive('b0'), overId('canvas-end'));
  expect(ids(onChange.mock.calls[0][0])).toEqual(['b1', 'b2', 'b0']);
});

test('a block dropped on itself changes nothing', () => {
  const onChange = renderCanvas(blocks(3));
  drop(blockActive('b1'), overId('b1'));
  expect(onChange).not.toHaveBeenCalled();
});

test.each([
  ['Add Button', 'BUTTON'],
  ['Add Divider', 'DIVIDER'],
  ['Add Feature Strip', 'FEATURE_STRIP'],
  ['Add FAQ', 'FAQ'],
  ['Add Notice Banner', 'NOTICE_BANNER'],
  ['Add Image Gallery', 'GALLERY'],
  ['Add Footer', 'FOOTER'],
  ['Add Testimonials', 'TESTIMONIALS'],
])('the palette offers %s and adds a %s block', async (label, type) => {
  const onAdd = jest.fn();
  render(<ComponentPalette onAdd={onAdd} />);
  await userEvent.click(screen.getByRole('button', { name: label }));
  expect(onAdd).toHaveBeenCalledWith(type);
});

test('the palette offers Add Image and adds an IMAGE block', async () => {
  const onAdd = jest.fn();
  render(<ComponentPalette onAdd={onAdd} />);
  await userEvent.click(screen.getByRole('button', { name: 'Add Image' }));
  expect(onAdd).toHaveBeenCalledWith('IMAGE');
});

describe('the searchable library', () => {
  const NAMES = ['Hero', 'Button', 'Notice Banner', 'Promo Rail', 'Product Grid', 'Product Row', 'Text Block', 'Feature Strip', 'FAQ', 'Testimonials', 'Image', 'Image Gallery', 'Contact Form', 'Newsletter', 'Divider', 'Footer'];

  test('shows every component under its group heading, in group order, hiding empty groups', () => {
    render(<ComponentPalette onAdd={jest.fn()} />);
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings).toEqual(['Banners and promos (4)', 'Products (2)', 'Content (4)', 'Media (2)', 'Forms (2)', 'Page (2)']);
    const adds = screen.getAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('aria-label'));
    expect(adds).toEqual(NAMES.map((n) => `Add ${n}`));
  });

  test('each item shows its icon, name and description, a drag grip named "Drag <name> onto the canvas" and a button named "Add <name>"', () => {
    render(<ComponentPalette onAdd={jest.fn()} />);
    for (const name of NAMES) {
      expect(screen.getByRole('button', { name: `Drag ${name} onto the canvas` })).toBeInTheDocument();
      const add = screen.getByRole('button', { name: `Add ${name}` });
      const item = add.parentElement!.parentElement as HTMLElement;
      expect(item.querySelector('svg.lucide')).not.toBeNull();
      expect(item).toHaveTextContent(name);
    }
    expect(screen.getByText('A large banner with a title, subtitle and button.')).toBeInTheDocument();
    // Descriptions remain readable in full below the name row.
    for (const entry of LIBRARY) {
      const description = screen.getByText(entry.description);
      expect(description).toHaveClass('text-xs');
      expect(description).not.toHaveClass('line-clamp-2');
      expect(screen.getByRole('button', { name: `Add ${entry.name}` }).parentElement).not.toContainElement(description);
    }
  });

  test('typing in the search field narrows the list and announces the count', async () => {
    const user = userEvent.setup();
    render(<ComponentPalette onAdd={jest.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('16 components');
    await user.type(screen.getByRole('searchbox', { name: 'Search components' }), 'photo');
    expect(screen.getByRole('status')).toHaveTextContent(/^2 components$/);
    expect(screen.getByRole('button', { name: 'Add Image' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Image Gallery' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Hero' })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Media (2)']);
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('No components match “zzz”.');
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
  });

  test('clearing the search restores the list', async () => {
    const user = userEvent.setup();
    render(<ComponentPalette onAdd={jest.fn()} />);
    const box = screen.getByRole('searchbox', { name: 'Search components' });
    await user.type(box, 'photo');
    await user.clear(box);
    expect(screen.getAllByRole('button', { name: /^Add / })).toHaveLength(16);
    expect(screen.getByRole('status')).toHaveTextContent('16 components');
  });

  test('search is case-insensitive and ignores surrounding spaces', async () => {
    const user = userEvent.setup();
    render(<ComponentPalette onAdd={jest.fn()} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search components' }), '  HERO ');
    expect(screen.getByRole('button', { name: 'Add Hero' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/^1 component$/);
  });

  test('at the block limit every Add button is disabled and the limit message shows', () => {
    render(<ComponentPalette onAdd={jest.fn()} atLimit />);
    for (const name of NAMES) expect(screen.getByRole('button', { name: `Add ${name}` })).toBeDisabled();
    expect(screen.getByText(`This page has reached the limit of ${MAX_BLOCKS} blocks.`)).toBeInTheDocument();
  });

  test('the search text is shown as text, not markup', async () => {
    const user = userEvent.setup();
    const { container } = render(<ComponentPalette onAdd={jest.fn()} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search components' }), '<b>x</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('No components match “<b>x</b>”.');
  });

  describe('collapsible groups', () => {
    const toggle = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} \\(`) });

    test('each heading holds a real toggle button, expanded by default, wired to its list', () => {
      render(<ComponentPalette onAdd={jest.fn()} />);
      for (const h of screen.getAllByRole('heading', { level: 4 })) {
        const btn = h.querySelector('button') as HTMLButtonElement;
        expect(btn).toHaveAttribute('type', 'button');
        expect(btn).toHaveAttribute('aria-expanded', 'true');
        const list = document.getElementById(btn.getAttribute('aria-controls') as string);
        expect(list).not.toBeNull();
        expect(h.parentElement).toContainElement(list);
      }
    });

    test('collapsing removes the group Add buttons and grips; expanding brings them back', async () => {
      const user = userEvent.setup();
      render(<ComponentPalette onAdd={jest.fn()} />);
      await user.click(toggle('Banners and promos'));
      expect(toggle('Banners and promos')).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: 'Add Hero' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Drag Hero onto the canvas' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Add Image' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('16 components');
      await user.click(toggle('Banners and promos'));
      expect(screen.getByRole('button', { name: 'Add Hero' })).toBeInTheDocument();
    });

    test('searching shows matching groups expanded and disables the toggles; clearing restores the collapsed state', async () => {
      const user = userEvent.setup();
      render(<ComponentPalette onAdd={jest.fn()} />);
      await user.click(toggle('Media'));
      await user.click(toggle('Content'));
      const box = screen.getByRole('searchbox', { name: 'Search components' });
      await user.type(box, 'photo');
      expect(screen.getByRole('button', { name: 'Add Image Gallery' })).toBeInTheDocument();
      expect(toggle('Media')).toBeDisabled();
      expect(toggle('Media')).toHaveAttribute('aria-expanded', 'true');
      await user.clear(box);
      expect(toggle('Media')).toHaveAttribute('aria-expanded', 'false');
      expect(toggle('Media')).not.toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Add Image Gallery' })).toBeNull();
      expect(toggle('Content')).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByRole('button', { name: 'Add Hero' })).toBeInTheDocument();
    });

    test('the search field section is sticky with an opaque background', () => {
      render(<ComponentPalette onAdd={jest.fn()} />);
      const section = screen.getByRole('searchbox').closest('div.sticky');
      expect(section).toHaveClass('top-0', 'bg-card');
    });
  });
});


test('search reset restores collapsed categories and returns focus to the search field', async () => {
  const user = userEvent.setup();
  render(<ComponentPalette onAdd={jest.fn()} />);
  await user.click(screen.getByRole('button', { name: /^Media \(2\)/ }));
  const search = screen.getByRole('searchbox', { name: 'Search components' });
  await user.type(search, 'photo');
  expect(screen.getByRole('button', { name: 'Add Image' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Clear component search' }));
  expect(search).toHaveValue('');
  expect(search).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Add Image' })).toBeNull();
  await user.type(search, 'not-a-component');
  await user.click(screen.getByRole('button', { name: 'Show all components' }));
  expect(search).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('16 components');
});

test('Escape clears an active search without bubbling to the enclosing editor', async () => {
  const user = userEvent.setup();
  const onKeyDown = jest.fn();
  render(<div onKeyDown={onKeyDown}><ComponentPalette onAdd={jest.fn()} /></div>);
  const search = screen.getByRole('searchbox');
  await user.type(search, 'photo');
  onKeyDown.mockClear();
  await user.keyboard('{Escape}');
  expect(search).toHaveValue('');
  expect(search).toHaveFocus();
  expect(onKeyDown).not.toHaveBeenCalled();
});
