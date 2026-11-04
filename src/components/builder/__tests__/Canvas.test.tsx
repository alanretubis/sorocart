import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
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
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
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

test('reordering from the drag handle still works', async () => {
  const user = userEvent.setup();
  const onChange = jest.fn();
  renderWith(three(), onChange);
  const [first] = screen.getAllByRole('button', { name: 'Drag to reorder component' });
  first.focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  await user.keyboard(' ');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(ids(onChange.mock.calls[0][0])).toEqual(['t', 'h', 'c']);
});

test('the block being dragged stays in place as a faded placeholder', async () => {
  const user = userEvent.setup();
  const { container } = renderWith(three());
  const [first] = screen.getAllByRole('button', { name: 'Drag to reorder component' });
  first.focus();
  await user.keyboard(' ');
  const cells = container.querySelectorAll('[data-block-cell]');
  expect(cells[0]).toHaveClass('opacity-50');
  expect(cells[1]).not.toHaveClass('opacity-50');
  await user.keyboard('{Escape}');
  expect(container.querySelectorAll('[data-block-cell]')[0]).not.toHaveClass('opacity-50');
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

test('dragging the resize handle changes only that block\'s span and never starts a reorder', () => {
  const onChange = jest.fn();
  const blocks = three();
  renderWith(blocks, onChange);
  const handle = screen.getByRole('slider', { name: 'Resize hero block' });
  fireEvent.pointerDown(handle, { clientX: 1200, pointerId: 1, button: 0, isPrimary: true });
  fireEvent.pointerMove(handle, { clientX: 1000, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1 });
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

test('the settings panel opens on its own full row after its block, outside the draggable cell', async () => {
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
  expect(children.indexOf(panel)).toBe(children.indexOf(cells[0]) + 1);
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
