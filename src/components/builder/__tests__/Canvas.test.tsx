import { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Canvas } from '@/components/builder/Canvas';
import { SaveErrorBanner } from '@/components/builder/SaveErrorBanner';
import { DEFAULT_LAYOUT } from '@/lib/blockLayout';
import { BlockSpan, StoreComponent } from '@/types/store';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent, MAX_BLOCKS } from '@/lib/storeContent';

beforeAll(() => {
  // jsdom has no crypto.randomUUID
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
});

const blocks = (n: number) => Array.from({ length: n }, (_, i) => createComponent('TEXT_BLOCK', `b${i}`, i));

const renderCanvas = (n: number, onChange = jest.fn()) =>
  render(
    <Canvas
      publicKey="GABC"
      components={blocks(n)}
      onChange={onChange}
      theme={THEME_PRESETS[0].theme}
      pages={[]}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />,
  );

test('Add buttons work below the block limit', () => {
  const onChange = jest.fn();
  renderCanvas(MAX_BLOCKS - 1, onChange);
  const add = screen.getByRole('button', { name: 'Add Hero' });
  expect(add).toBeEnabled();
  fireEvent.click(add);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][0]).toHaveLength(MAX_BLOCKS);
  expect(screen.queryByText(/limit/i)).not.toBeInTheDocument();
});

test('Add buttons are disabled with an explanation at the block limit', () => {
  const onChange = jest.fn();
  renderCanvas(MAX_BLOCKS, onChange);
  for (const name of ['Add Hero', 'Add Product Grid', 'Add Text Block', 'Add Contact Form']) {
    const b = screen.getByRole('button', { name });
    expect(b).toBeDisabled();
    fireEvent.click(b);
  }
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByText(`This page has reached the limit of ${MAX_BLOCKS} blocks.`)).toBeInTheDocument();
});

const edits = () => screen.getAllByRole('button', { name: /^Edit .* block( \d+)?$/ }).map((b) => b.getAttribute('aria-label'));

test('two blocks of the same type get numbered Edit names', () => {
  render(
    <Canvas
      publicKey="GABC"
      components={[createComponent('HERO', 'h1', 0), createComponent('HERO', 'h2', 1), createComponent('TEXT_BLOCK', 't', 2)]}
      onChange={jest.fn()}
      theme={THEME_PRESETS[0].theme}
      pages={[]}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />,
  );
  expect(edits()).toEqual(['Edit hero block 1', 'Edit hero block 2', 'Edit text block']);
});

test('a lone block of its type keeps the plain Edit name', () => {
  renderCanvas(1);
  expect(edits()).toEqual(['Edit text block']);
});

// --- Grid placement and resizing -------------------------------------------

const theme = THEME_PRESETS[0].theme;
const sized = (c: StoreComponent, span: BlockSpan): StoreComponent => ({ ...c, layout: { ...DEFAULT_LAYOUT, span } });

// jsdom lays nothing out. Give every block cell a 100px-tall box stacked by
// its position in the grid, and the grid a measured width, so dnd-kit and the
// resize handle have real geometry to work with.
const GRID_WIDTH = 1200;
let restoreRect: (() => void) | null = null;
beforeEach(() => {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const box = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
    if (this.hasAttribute('data-block-grid')) return box(0, 0, GRID_WIDTH, 1000);
    if (this.hasAttribute('data-block-cell')) {
      const cells = Array.from(this.parentElement?.querySelectorAll(':scope > [data-block-cell]') ?? []);
      return box(0, cells.indexOf(this) * 100, GRID_WIDTH, 90);
    }
    // dnd-kit measures the overlay's content, which fills the overlay's
    // fixed-position wrapper; report the box its inline styles describe.
    const wrapper = this.hasAttribute('data-block-overlay') ? this.parentElement : null;
    if (wrapper) {
      const px = (v: string) => parseFloat(v) || 0;
      return box(px(wrapper.style.left), px(wrapper.style.top), px(wrapper.style.width), px(wrapper.style.height));
    }
    return original.call(this);
  };
  restoreRect = () => {
    Element.prototype.getBoundingClientRect = original;
  };
});
afterEach(() => restoreRect?.());

beforeAll(() => {
  class PointerEventStub extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
      this.isPrimary = init.isPrimary ?? true;
    }
  }
  Object.defineProperty(window, 'PointerEvent', { value: PointerEventStub, configurable: true });
});

const renderWith = (components: StoreComponent[], onChange = jest.fn()) =>
  render(
    <Canvas publicKey="GABC" components={components} onChange={onChange} theme={theme} pages={[]} isLoading={false} products={[]} productsLoading={false} />,
  );

const three = () => [createComponent('HERO', 'h', 0), createComponent('TEXT_BLOCK', 't', 1), createComponent('CONTACT_FORM', 'c', 2)];
const ids = (cs: StoreComponent[]) => cs.map((c) => c.id);

const grips = () => screen.getAllByRole('button', { name: /^Drag to reorder / });
const gripNames = () => grips().map((b) => b.getAttribute('aria-label'));

test('reordering from the drag handle still works', async () => {
  const user = userEvent.setup();
  const onChange = jest.fn();
  renderWith(three(), onChange);
  screen.getByRole('button', { name: 'Drag to reorder hero block' }).focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  await user.keyboard(' ');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(ids(onChange.mock.calls[0][0])).toEqual(['t', 'h', 'c']);
});

describe('keyboard reordering of blocks', () => {
  const six = () => blocks(6);

  test('Space on block 3, ArrowUp twice, Space reports the new order once', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    const grip = screen.getByRole('button', { name: 'Drag to reorder text block 3' });
    grip.focus();
    await user.keyboard(' ');
    expect(screen.getByText(/Picked up text block 3\. It is at position 3 of 6/)).toBeInTheDocument();
    await user.keyboard('{ArrowUp}');
    await user.keyboard('{ArrowUp}');
    expect(onChange).not.toHaveBeenCalled();
    // The lifted block is shown at its new place, and its grip keeps focus.
    expect(gripNames()[0]).toBe('Drag to reorder text block 3');
    expect(screen.getByRole('button', { name: 'Drag to reorder text block 3' })).toBe(grip);
    expect(grip).toHaveFocus();
    expect(screen.getByText('text block 3 is at position 1 of 6.')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(ids(onChange.mock.calls[0][0])).toEqual(['b2', 'b0', 'b1', 'b3', 'b4', 'b5']);
    expect(grip).toHaveFocus();
  });

  test('Enter also picks up and drops, and Right and Left move later and earlier', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    screen.getByRole('button', { name: 'Drag to reorder text block 2' }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'b2', 'b3', 'b1', 'b4', 'b5']);
  });

  test('Escape puts the block back and reports nothing', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    const before = gripNames();
    screen.getByRole('button', { name: 'Drag to reorder text block 3' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowUp}');
    await user.keyboard('{Escape}');
    expect(onChange).not.toHaveBeenCalled();
    expect(gripNames()).toEqual(before);
    expect(screen.getByText(/Moving text block 3 was cancelled/)).toBeInTheDocument();
  });

  test('dropping a block where it started reports nothing', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    screen.getByRole('button', { name: 'Drag to reorder text block 6' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}');
    await user.keyboard(' ');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('arrows never scroll the window, and the move still happens', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const scrollBy = jest.fn();
    const scrollTo = jest.fn();
    Object.defineProperty(window, 'scrollBy', { value: scrollBy, configurable: true, writable: true });
    Object.defineProperty(window, 'scrollTo', { value: scrollTo, configurable: true, writable: true });
    renderWith(six(), onChange);
    screen.getByRole('button', { name: 'Drag to reorder text block 5' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}');
    await user.keyboard(' ');
    expect(scrollBy).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'b1', 'b2', 'b3', 'b5', 'b4']);
  });

  test('Tab away cancels the move', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    const before = gripNames();
    screen.getByRole('button', { name: 'Drag to reorder text block 2' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Edit text block 2' })).toHaveFocus();
    expect(gripNames()).toEqual(before);
    expect(screen.getByText(/Moving text block 2 was cancelled/)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('the lifted block is highlighted in place, not faded, and Escape clears it', async () => {
    const user = userEvent.setup();
    const { container } = renderWith(three());
    screen.getByRole('button', { name: 'Drag to reorder hero block' }).focus();
    await user.keyboard(' ');
    const cells = container.querySelectorAll('[data-block-cell]');
    expect(cells[0]).toHaveAttribute('data-lifted');
    expect(cells[0]).not.toHaveClass('opacity-50');
    expect(cells[1]).not.toHaveAttribute('data-lifted');
    await user.keyboard('{Escape}');
    expect(container.querySelectorAll('[data-block-cell]')[0]).not.toHaveAttribute('data-lifted');
  });

  test('the grip describes the keys it follows', () => {
    renderWith(three());
    const grip = screen.getByRole('button', { name: 'Drag to reorder hero block' });
    expect(grip).toHaveAttribute('aria-roledescription', 'sortable');
    expect(grip).toHaveAccessibleDescription(/Space or Enter to pick it up.*arrow keys.*Escape to cancel/);
  });

  test('arrow keys on a resize slider resize and never move the block', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    renderWith(six(), onChange);
    screen.getByRole('slider', { name: 'Resize text block 3' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(ids(onChange.mock.calls[0][0])).toEqual(['b0', 'b1', 'b2', 'b3', 'b4', 'b5']);
    expect(document.body).not.toHaveTextContent(/picked up/i);
  });
});

test('blocks of the same type get numbered grip and resize names; a lone block does not', () => {
  renderWith([createComponent('HERO', 'h1', 0), createComponent('HERO', 'h2', 1), createComponent('TEXT_BLOCK', 't', 2)]);
  expect(gripNames()).toEqual(['Drag to reorder hero block 1', 'Drag to reorder hero block 2', 'Drag to reorder text block']);
  expect(screen.getAllByRole('slider').map((s) => s.getAttribute('aria-label'))).toEqual([
    'Resize hero block 1',
    'Resize hero block 2',
    'Resize text block',
  ]);
});

test('each block has a resize slider named after it', () => {
  renderWith(three());
  expect(screen.getAllByRole('slider').map((s) => s.getAttribute('aria-label'))).toEqual([
    'Resize hero block',
    'Resize text block',
    'Resize contact form block',
  ]);
});

test('resizing by keyboard changes only that block\'s span and leaves the order alone', () => {
  const onChange = jest.fn();
  const blocks = three();
  renderWith(blocks, onChange);
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Resize text block' }), { key: 'ArrowLeft' });
  expect(onChange).toHaveBeenCalledTimes(1);
  const next: StoreComponent[] = onChange.mock.calls[0][0];
  expect(ids(next)).toEqual(['h', 't', 'c']);
  expect(next[0]).toBe(blocks[0]);
  expect(next[2]).toBe(blocks[2]);
  expect(next[1]).toEqual({ ...blocks[1], layout: { ...DEFAULT_LAYOUT, span: 9 } });
});

test('dragging the resize handle changes only that block\'s span, keeps the order, and no block is picked up', () => {
  const onChange = jest.fn();
  const blocks = three();
  const { container } = renderWith(blocks, onChange);
  const handle = screen.getByRole('slider', { name: 'Resize hero block' });
  fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0, isPrimary: true });
  fireEvent.pointerMove(handle, { clientX: 1000, pointerId: 1, buttons: 1 });
  fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1, buttons: 1 });
  // Mid-drag: no cell is the faded drag placeholder and the drag overlay is empty.
  expect(container.querySelector('[data-block-cell].opacity-50')).toBeNull();
  expect(document.querySelector('[data-block-overlay]')).toBeNull();
  fireEvent.pointerUp(handle, { clientX: 600, pointerId: 1 });
  const spans = onChange.mock.calls.map((c) => (c[0] as StoreComponent[])[0].layout?.span);
  expect(spans).toEqual([9, 6]);
  for (const [cs] of onChange.mock.calls as StoreComponent[][][]) {
    expect(ids(cs)).toEqual(['h', 't', 'c']);
    expect(cs[1]).toBe(blocks[1]);
    expect(cs[2]).toBe(blocks[2]);
  }
  expect(document.body).not.toHaveTextContent(/picked up/i);
});

test('resizing to full width keeps other layout settings, and at the default removes the layout key', () => {
  const onChange = jest.fn();
  const styled: StoreComponent = { ...createComponent('HERO', 'h', 0), layout: { ...DEFAULT_LAYOUT, span: 9, padding: 'compact' } };
  const plain = sized(createComponent('TEXT_BLOCK', 't', 1), 9);
  renderWith([styled, plain], onChange);
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Resize hero block' }), { key: 'End' });
  expect(onChange.mock.calls[0][0][0].layout).toEqual({ ...DEFAULT_LAYOUT, span: 12, padding: 'compact' });
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Resize text block' }), { key: 'ArrowRight' });
  const resized: StoreComponent = onChange.mock.calls[1][0][1];
  expect(resized.layout).toBeUndefined();
  expect('layout' in resized).toBe(false);
});

// Canvas is controlled: the page owns the draft and shows the save error. This
// harness stands in for it, with a save that always fails.
function FailingSaveHarness({ initial }: { initial: StoreComponent[] }) {
  const [components, setComponents] = useState(initial);
  const [saveError, setSaveError] = useState<string | null>(null);
  return (
    <>
      <SaveErrorBanner message={saveError} onRetry={() => undefined} />
      <Canvas
        publicKey="GABC"
        components={components}
        onChange={(next) => {
          setComponents(next);
          setSaveError('Could not save your changes.');
        }}
        theme={theme}
        pages={[]}
        isLoading={false}
        products={[]}
        productsLoading={false}
      />
    </>
  );
}

test('a failed save leaves the resized block at its new span on screen', () => {
  const { container } = render(<FailingSaveHarness initial={three()} />);
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Resize text block' }), { key: 'Home' });
  expect(screen.getByText('Could not save your changes.')).toBeInTheDocument();
  const slider = screen.getByRole('slider', { name: 'Resize text block' });
  expect(slider).toHaveAttribute('aria-valuenow', '3');
  expect(container.querySelectorAll('[data-block-cell]')[1]).toHaveClass('md:col-span-3');
});

test('the settings panel opens on its own full row after its block\'s row, outside the draggable cell', async () => {
  const { container } = renderWith([sized(createComponent('HERO', 'h', 0), 4), sized(createComponent('TEXT_BLOCK', 't', 1), 4)]);
  const edit = screen.getByRole('button', { name: 'Edit hero block' });
  await userEvent.click(edit);
  expect(edit).toHaveAttribute('aria-expanded', 'true');
  const panel = screen.getByLabelText('Title').closest('[data-block-panel]') as HTMLElement;
  expect(panel).toHaveClass('col-span-12');
  expect(panel.className).not.toMatch(/md:col-span-/);
  expect(panel.parentElement).toHaveAttribute('data-block-grid');
  const cells = Array.from(container.querySelectorAll('[data-block-cell]'));
  expect(cells.some((cell) => cell.contains(panel))).toBe(false);
  const children = Array.from(panel.parentElement?.children ?? []);
  // Both Thirds share a row, so the panel follows the second one (the row's end).
  expect(children.indexOf(panel)).toBe(children.indexOf(cells[1]) + 1);
});

test('typing in an open block\'s field keeps focus and never starts a drag', async () => {
  function Harness() {
    const [components, setComponents] = useState<StoreComponent[]>([sized(createComponent('HERO', 'h', 0), 4)]);
    return <Canvas publicKey="GABC" components={components} onChange={setComponents} theme={theme} pages={[]} isLoading={false} products={[]} productsLoading={false} />;
  }
  render(<Harness />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
  const title = screen.getByLabelText('Title');
  await userEvent.clear(title);
  await userEvent.type(title, 'a b');
  expect(screen.getByLabelText('Title')).toBe(title);
  expect(title).toHaveFocus();
  expect(title).toHaveValue('a b');
  expect(document.body).not.toHaveTextContent(/picked up/i);
});

describe('the settings panel goes after the last block of its row', () => {
  const half = (id: string, i: number) => sized(createComponent('TEXT_BLOCK', id, i), 6);
  const third = (id: string, i: number) => sized(createComponent('TEXT_BLOCK', id, i), 4);
  const full = (id: string, i: number) => createComponent('HERO', id, i);
  // The grid's children in order, cells by their slider's block index and the panel as 'panel'.
  const order = (container: HTMLElement) => {
    const grid = container.querySelector('[data-block-grid]') as HTMLElement;
    const cells = Array.from(grid.querySelectorAll(':scope > [data-block-cell]'));
    return Array.from(grid.children).map((el) => (el.hasAttribute('data-block-panel') ? 'panel' : `cell${cells.indexOf(el)}`));
  };
  const open = (name: string) => userEvent.click(screen.getByRole('button', { name }));

  test('Half A + Half B with A open: the panel follows B', async () => {
    const { container } = renderWith([half('a', 0), half('b', 1)]);
    await open('Edit text block 1');
    expect(order(container)).toEqual(['cell0', 'cell1', 'panel']);
  });

  test('three Thirds with the first open: the panel follows the third', async () => {
    const { container } = renderWith([third('a', 0), third('b', 1), third('c', 2), third('d', 3)]);
    await open('Edit text block 1');
    expect(order(container)).toEqual(['cell0', 'cell1', 'cell2', 'panel', 'cell3']);
  });

  test('a Half then a Full block with the Half open: the panel directly follows the Half', async () => {
    const { container } = renderWith([half('a', 0), full('b', 1)]);
    await open('Edit text block');
    expect(order(container)).toEqual(['cell0', 'panel', 'cell1']);
  });

  test('opening the last block of a row puts the panel right after it', async () => {
    const { container } = renderWith([half('a', 0), half('b', 1), half('c', 2)]);
    await open('Edit text block 2');
    expect(order(container)).toEqual(['cell0', 'cell1', 'panel', 'cell2']);
    await open('Edit text block 3');
    expect(order(container)).toEqual(['cell0', 'cell1', 'cell2', 'panel']);
  });

  test('when a width change moves the panel, the focused field keeps focus', async () => {
    const onChange = jest.fn();
    const blocks = [half('a', 0), half('b', 1)];
    const { container, rerender } = renderWith(blocks, onChange);
    await open('Edit text block 1');
    const heading = screen.getByLabelText('Heading');
    heading.focus();
    const wider = [{ ...blocks[0], layout: undefined }, blocks[1]];
    delete wider[0].layout;
    rerender(<Canvas publicKey="GABC" components={wider} onChange={onChange} theme={theme} pages={[]} isLoading={false} products={[]} productsLoading={false} />);
    expect(order(container)).toEqual(['cell0', 'panel', 'cell1']);
    expect(screen.getByLabelText('Heading')).toBe(heading);
    expect(heading).toHaveFocus();
    // And back: this time the panel's own node moves to after B.
    rerender(<Canvas publicKey="GABC" components={blocks} onChange={onChange} theme={theme} pages={[]} isLoading={false} products={[]} productsLoading={false} />);
    expect(order(container)).toEqual(['cell0', 'cell1', 'panel']);
    expect(screen.getByLabelText('Heading')).toBe(heading);
    expect(heading).toHaveFocus();
  });
});

describe('palette slot', () => {
  const renderWithSlot = (slot: HTMLElement | null) =>
    render(
      <Canvas
        publicKey="GABC"
        components={blocks(1)}
        onChange={jest.fn()}
        theme={THEME_PRESETS[0].theme}
        pages={[]}
        isLoading={false}
        products={[]}
        productsLoading={false}
        paletteSlot={slot}
      />,
    );

  test('with a slot, the palette renders inside it and not in the canvas', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const { container } = renderWithSlot(slot);
    expect(slot).toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
    expect(container).not.toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
    slot.remove();
  });

  test('a palette in a slot still adds blocks through the canvas', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const onChange = jest.fn();
    render(
      <Canvas
        publicKey="GABC"
        components={blocks(1)}
        onChange={onChange}
        theme={THEME_PRESETS[0].theme}
        pages={[]}
        isLoading={false}
        products={[]}
        productsLoading={false}
        paletteSlot={slot}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add Hero' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toHaveLength(2);
    slot.remove();
  });

  test('with a slot that is not there yet (null), nothing renders until it exists', () => {
    renderWithSlot(null);
    expect(screen.queryByRole('button', { name: 'Add Hero' })).not.toBeInTheDocument();
  });

  test('without the prop, the palette stays above the blocks as before', () => {
    const { container } = renderCanvas(1);
    expect(container).toContainElement(screen.getByRole('button', { name: 'Add Hero' }));
  });
});

// --- Selection and the settings slot ----------------------------------------

describe('selection and the settings slot', () => {
  const mk = () => [createComponent('HERO', 'h', 0), createComponent('TEXT_BLOCK', 't', 1)];
  const props = (components: StoreComponent[], onChange = jest.fn()) => ({
    publicKey: 'GABC',
    components,
    onChange,
    theme,
    pages: [],
    isLoading: false,
    products: [],
    productsLoading: false,
  });
  const makeSlot = () => {
    const slot = document.createElement('div');
    slot.setAttribute('data-testid', 'slot');
    document.body.appendChild(slot);
    return slot;
  };
  const inSlot = (slot: HTMLElement) => ({ ...within(slot) });

  afterEach(() => {
    document.querySelectorAll('[data-testid="slot"]').forEach((el) => el.remove());
  });

  test("with a settings slot, the selected block's settings render in the slot and not under the block", async () => {
    const slot = makeSlot();
    const { container } = render(<Canvas {...props(mk())} settingsSlot={slot} />);
    expect(slot).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    expect(inSlot(slot).getByRole('heading', { name: 'Hero block settings' })).toBeInTheDocument();
    expect(inSlot(slot).getByLabelText('Title')).toBeInTheDocument();
    expect(container.querySelector('[data-block-panel]')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hero block settings' })).toHaveFocus();
  });

  test('a null slot renders no settings at all, not inline', async () => {
    const { container } = render(<Canvas {...props(mk())} settingsSlot={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    expect(container.querySelector('[data-block-panel]')).toBeNull();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  test('without a slot, they stay inline in [data-block-panel] as before', async () => {
    const { container } = render(<Canvas {...props(mk())} />);
    const edit = screen.getByRole('button', { name: 'Edit hero block' });
    await userEvent.click(edit);
    expect(container.querySelector('[data-block-panel]')).toContainElement(screen.getByLabelText('Title'));
    expect(screen.queryByRole('heading', { name: /settings/ })).not.toBeInTheDocument();
    expect(edit).toHaveFocus();
  });

  test('selecting another block switches the slot content', async () => {
    const slot = makeSlot();
    render(<Canvas {...props(mk())} settingsSlot={slot} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
    expect(inSlot(slot).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
    expect(inSlot(slot).queryByRole('heading', { name: 'Hero block settings' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Edit text block' })).toHaveAttribute('aria-expanded', 'true');
  });

  test("Close and Escape clear the selection and return focus to that block's Edit button", async () => {
    const slot = makeSlot();
    render(<Canvas {...props(mk())} settingsSlot={slot} />);
    const edit = screen.getByRole('button', { name: 'Edit text block' });
    await userEvent.click(edit);
    await userEvent.click(inSlot(slot).getByRole('button', { name: 'Close' }));
    expect(slot).toBeEmptyDOMElement();
    expect(edit).toHaveFocus();
    expect(edit).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(edit);
    await userEvent.type(inSlot(slot).getByLabelText('Heading'), '{Escape}');
    expect(slot).toBeEmptyDOMElement();
    expect(edit).toHaveFocus();
  });

  test('removing the selected block clears the selection and empties the slot', async () => {
    const slot = makeSlot();
    const onChange = jest.fn();
    render(<Canvas {...props(mk(), onChange)} settingsSlot={slot} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    const cell = screen.getByRole('button', { name: 'Edit hero block' }).closest('[data-block-cell]') as HTMLElement;
    await userEvent.click(within(cell).getByRole('button', { name: 'Remove component' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(slot).toBeEmptyDOMElement();
  });

  test('a controlled canvas reports selection through onSelect and follows selectedId', async () => {
    const slot = makeSlot();
    const onSelect = jest.fn();
    const { rerender } = render(<Canvas {...props(mk())} settingsSlot={slot} selectedId="t" onSelect={onSelect} />);
    expect(inSlot(slot).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    expect(onSelect).toHaveBeenLastCalledWith('h', 'edit');
    // The owner has not changed selectedId, so the canvas still shows the text block.
    expect(inSlot(slot).getByRole('heading', { name: 'Text block settings' })).toBeInTheDocument();
    rerender(<Canvas {...props(mk())} settingsSlot={slot} selectedId={null} onSelect={onSelect} />);
    expect(slot).toBeEmptyDOMElement();
    await userEvent.click(inSlot(slot).queryByRole('button', { name: 'Close' }) ?? screen.getByRole('button', { name: 'Edit text block' }));
    expect(onSelect).toHaveBeenLastCalledWith('t', 'edit');
  });

  describe('click to select (settings slot only)', () => {
    const heroCell = () => screen.getByRole('button', { name: 'Edit hero block' }).closest('[data-block-cell]') as HTMLElement;
    const heroText = () => within(heroCell()).getByRole('heading');

    test('clicking a block selects it with reason click, without moving focus, and does not toggle it off', async () => {
      const slot = makeSlot();
      const onSelect = jest.fn();
      render(<Canvas {...props(mk())} settingsSlot={slot} onSelect={onSelect} />);
      await userEvent.click(heroText());
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenLastCalledWith('h', 'click');
      expect(inSlot(slot).getByRole('heading', { name: 'Hero block settings' })).toBeInTheDocument();
      expect(inSlot(slot).getByRole('heading', { name: 'Hero block settings' })).not.toHaveFocus();
      await userEvent.click(heroText());
      expect(inSlot(slot).getByRole('heading', { name: 'Hero block settings' })).toBeInTheDocument();
    });

    test('Edit, Remove, the drag handle and the resize handle do not also select by click', async () => {
      const slot = makeSlot();
      const onSelect = jest.fn();
      render(<Canvas {...props(mk())} settingsSlot={slot} onSelect={onSelect} />);
      await userEvent.click(within(heroCell()).getByRole('button', { name: 'Edit hero block' }));
      expect(onSelect.mock.calls).toEqual([['h', 'edit']]);
      onSelect.mockClear();
      await userEvent.click(within(heroCell()).getByRole('button', { name: /^Drag to reorder/ }));
      await userEvent.click(within(heroCell()).getByRole('slider'));
      expect(onSelect).not.toHaveBeenCalled();
      await userEvent.click(within(heroCell()).getByRole('button', { name: 'Remove component' }));
      expect(onSelect.mock.calls.every((c) => c[1] === 'clear')).toBe(true);
    });

    test('a click on an interactive element inside a block does not select it', async () => {
      const slot = makeSlot();
      const onSelect = jest.fn();
      const grid = createComponent('PRODUCT_GRID', 'g', 0);
      render(<Canvas {...props([grid])} settingsSlot={slot} onSelect={onSelect} />);
      const cell = screen.getByRole('button', { name: /^Edit / }).closest('[data-block-cell]') as HTMLElement;
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'inside');
      cell.querySelector('.flex-1.min-w-0')!.appendChild(input);
      await userEvent.click(input);
      expect(onSelect).not.toHaveBeenCalled();
    });

    test('clicking an FAQ question toggles it and does not select the block', async () => {
      const slot = makeSlot();
      const onSelect = jest.fn();
      const faq = createComponent('FAQ', 'f', 0);
      render(<Canvas {...props([faq])} settingsSlot={slot} onSelect={onSelect} />);
      const cell = screen.getByRole('button', { name: 'Edit faq block' }).closest('[data-block-cell]') as HTMLElement;
      const summary = cell.querySelector('summary') as HTMLElement;
      const details = summary.closest('details') as HTMLDetailsElement;
      expect(details.open).toBe(false);
      await userEvent.click(summary);
      expect(details.open).toBe(true);
      expect(onSelect).not.toHaveBeenCalled();
    });

    test('without a slot a click does not select', async () => {
      const onSelect = jest.fn();
      render(<Canvas {...props(mk())} onSelect={onSelect} />);
      await userEvent.click(heroText());
      expect(onSelect).not.toHaveBeenCalled();
    });

    test('the library Add reports reason add', async () => {
      const slot = makeSlot();
      const onSelect = jest.fn();
      render(<Canvas {...props(mk())} settingsSlot={slot} onSelect={onSelect} />);
      await userEvent.click(screen.getByRole('button', { name: 'Add Image' }));
      expect(onSelect).toHaveBeenLastCalledWith('new-id', 'add');
    });
  });

  test("the selected block's cell is marked", async () => {
    const { container } = render(<Canvas {...props(mk())} />);
    const cells = () => Array.from(container.querySelectorAll('[data-block-cell]'));
    expect(cells().some((c) => c.hasAttribute('data-selected'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
    expect(cells()[0]).not.toHaveAttribute('data-selected');
    expect(cells()[1]).toHaveAttribute('data-selected');
    expect(cells()[1]).toHaveClass('ring-2');
  });

  test('clicking empty canvas clears the selection', async () => {
    const slot = makeSlot();
    const { container } = render(<Canvas {...props(mk())} settingsSlot={slot} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    // A click on a block does not clear it.
    await userEvent.click(container.querySelector('[data-block-cell]') as HTMLElement);
    expect(slot).not.toBeEmptyDOMElement();
    await userEvent.click(container.querySelector('[data-block-grid]') as HTMLElement);
    expect(slot).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole('button', { name: 'Edit hero block' }));
    await userEvent.click(container.querySelector('[data-canvas-drop]') as HTMLElement);
    expect(slot).toBeEmptyDOMElement();
  });

  test('Escape closes an open dropdown first, then the panel', async () => {
    const slot = makeSlot();
    const onSelect = jest.fn();
    render(<Canvas {...props(mk())} settingsSlot={slot} onSelect={onSelect} />);
    const edit = screen.getByRole('button', { name: 'Edit hero block' });
    await userEvent.click(edit);
    onSelect.mockClear();
    const align = inSlot(slot).getAllByRole('combobox')[0];
    await userEvent.click(align);
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(inSlot(slot).getByRole('heading', { name: 'Hero block settings' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onSelect).toHaveBeenLastCalledWith(null, 'clear');
    expect(slot).toBeEmptyDOMElement();
    expect(edit).toHaveFocus();
  });

  test('a block added from the library is selected without moving focus', async () => {
    const slot = makeSlot();
    function Harness() {
      const [components, setComponents] = useState(mk());
      return <Canvas {...props(components)} onChange={setComponents} settingsSlot={slot} />;
    }
    render(<Harness />);
    const add = screen.getByRole('button', { name: 'Add Hero' });
    await userEvent.click(add);
    expect(inSlot(slot).getByRole('heading', { name: /settings/ })).toBeInTheDocument();
    expect(add).toHaveFocus();
  });

  test('typing in a settings field in the slot keeps focus after the draft updates', async () => {
    const slot = makeSlot();
    function Harness() {
      const [components, setComponents] = useState(mk());
      return <Canvas {...props(components)} onChange={setComponents} settingsSlot={slot} />;
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit text block' }));
    const input = inSlot(slot).getByLabelText('Heading');
    await userEvent.clear(input);
    await userEvent.type(input, 'abc');
    expect(inSlot(slot).getByLabelText('Heading')).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('abc');
  });
});
