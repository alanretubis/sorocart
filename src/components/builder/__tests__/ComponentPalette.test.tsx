import { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Active, DndContextProps, DragEndEvent, Over } from '@dnd-kit/core';
import { Canvas } from '@/components/builder/Canvas';
import { ComponentPalette } from '@/components/builder/ComponentPalette';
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

test('the palette offers Add Image and adds an IMAGE block', async () => {
  const onAdd = jest.fn();
  render(<ComponentPalette onAdd={onAdd} />);
  await userEvent.click(screen.getByRole('button', { name: 'Add Image' }));
  expect(onAdd).toHaveBeenCalledWith('IMAGE');
});
