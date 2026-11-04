import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Active, DndContextProps, Over } from '@dnd-kit/core';
import { SortableList } from '@/components/builder/SortableList';

// Pointer drags cannot be simulated in jsdom (no layout), so the list's real
// DndContext is rendered and its handlers are called with what a drag produces.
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
const dnd = (): DndContextProps => {
  if (!mockDnd) throw new Error('the list rendered no DndContext');
  return mockDnd;
};
const noRect = { current: { initial: null, translated: null } };
const activeOf = (id: string): Active => ({ id, data: { current: undefined }, rect: noRect });
const overOf = (id: string): Over => ({ id, rect: { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }, disabled: false, data: { current: undefined } });

interface Item {
  id: string;
  name: string;
}

const items: Item[] = [
  { id: 'a', name: 'Apples' },
  { id: 'b', name: 'Bread' },
  { id: 'c', name: 'Cheese' },
];

const renderList = (onReorder = jest.fn(), strategy?: 'vertical' | 'rect') => {
  render(
    <SortableList
      items={items}
      onReorder={onReorder}
      label={(item) => item.name}
      strategy={strategy}
      renderItem={(item, handle) => (
        <div>
          {handle}
          <span>{item.name}</span>
          <input aria-label={`Note for ${item.name}`} />
        </div>
      )}
    />,
  );
  return onReorder;
};

const drag = async (name: string, keys: string[]) => {
  const user = userEvent.setup();
  screen.getByRole('button', { name: `Drag to reorder ${name}` }).focus();
  await user.keyboard(' ');
  for (const k of keys) await user.keyboard(k);
  await user.keyboard(' ');
};

test('each item has a drag handle named after it', () => {
  renderList();
  expect(screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'))).toEqual([
    'Drag to reorder Apples',
    'Drag to reorder Bread',
    'Drag to reorder Cheese',
  ]);
});

test('dragging item 3 above item 1 reports the new order', async () => {
  const onReorder = renderList();
  await drag('Cheese', ['{ArrowUp}', '{ArrowUp}']);
  expect(onReorder).toHaveBeenCalledTimes(1);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['c', 'a', 'b']);
});

test('the keyboard moves an item down with Space, Arrow, Space', async () => {
  const onReorder = renderList();
  await drag('Apples', ['{ArrowDown}']);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'a', 'c']);
});

test('a rect list moves sideways', async () => {
  const onReorder = renderList(jest.fn(), 'rect');
  await drag('Apples', ['{ArrowRight}', '{ArrowRight}']);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'c', 'a']);
});

test('the list is reported once, on the drop, and the handle keeps focus while moving', async () => {
  const onReorder = renderList();
  const user = userEvent.setup();
  const handle = screen.getByRole('button', { name: 'Drag to reorder Apples' });
  handle.focus();
  await user.keyboard(' ');
  expect(screen.getByText(/Picked up Apples\. It is at position 1 of 3/)).toBeInTheDocument();
  await user.keyboard('{ArrowDown}');
  await user.keyboard('{ArrowDown}');
  expect(onReorder).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Drag to reorder Apples' })).toHaveFocus();
  expect(screen.getByText('Apples is at position 3 of 3.')).toBeInTheDocument();
  await user.keyboard(' ');
  expect(onReorder).toHaveBeenCalledTimes(1);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'c', 'a']);
});

test('Escape puts a lifted item back and reports nothing', async () => {
  const onReorder = renderList();
  await drag('Cheese', ['{ArrowUp}', '{Escape}']);
  expect(onReorder).not.toHaveBeenCalled();
  expect(screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'))).toEqual([
    'Drag to reorder Apples',
    'Drag to reorder Bread',
    'Drag to reorder Cheese',
  ]);
});

test('a rect list moves through the items in order, whatever the arrow', async () => {
  const onReorder = renderList(jest.fn(), 'rect');
  await drag('Apples', ['{ArrowDown}']);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'a', 'c']);
});

test('dropping an item where it started does not report a change', async () => {
  const onReorder = renderList();
  await drag('Bread', []);
  expect(onReorder).not.toHaveBeenCalled();
});

test('typing a space in the item content never starts a drag', async () => {
  const onReorder = renderList();
  const user = userEvent.setup();
  const note = screen.getByLabelText('Note for Bread');
  await user.type(note, 'a b');
  expect(note).toHaveValue('a b');
  expect(note).toHaveFocus();
  expect(document.body).not.toHaveTextContent(/picked up/i);
  expect(onReorder).not.toHaveBeenCalled();
});

test('the controlled list shows the reported order', async () => {
  function Harness() {
    const [list, setList] = useState(items);
    return (
      <SortableList items={list} onReorder={setList} label={(item) => item.name} renderItem={(item, handle) => <div>{handle}{item.name}</div>} />
    );
  }
  render(<Harness />);
  await drag('Cheese', ['{ArrowUp}']);
  expect(screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'))).toEqual([
    'Drag to reorder Apples',
    'Drag to reorder Cheese',
    'Drag to reorder Bread',
  ]);
});

const handleNames = () => screen.getAllByRole('button', { name: /^Drag to reorder / }).map((b) => b.getAttribute('aria-label'));

test('a pointer drag started while an item is lifted clears the lift and drops from the real order', async () => {
  const user = userEvent.setup();
  const spy = jest.fn();
  function Harness() {
    const [list, setList] = useState(items);
    return (
      <SortableList
        items={list}
        onReorder={(next) => {
          spy(next);
          setList(next);
        }}
        label={(item) => item.name}
        renderItem={(item, handle) => <div>{handle}{item.name}</div>}
      />
    );
  }
  render(<Harness />);
  screen.getByRole('button', { name: 'Drag to reorder Apples' }).focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  expect(handleNames()).toEqual(['Drag to reorder Bread', 'Drag to reorder Apples', 'Drag to reorder Cheese']);
  act(() => dnd().onDragStart?.({ active: activeOf('a') }));
  // The lift is gone: the saved order is back on screen and no handle is lifted.
  expect(handleNames()).toEqual(['Drag to reorder Apples', 'Drag to reorder Bread', 'Drag to reorder Cheese']);
  expect(screen.getByRole('button', { name: 'Drag to reorder Apples' })).not.toHaveClass('ring-2');
  act(() => dnd().onDragEnd?.({ active: activeOf('a'), over: overOf('c'), collisions: null, delta: { x: 0, y: 0 } }));
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'c', 'a']);
  expect(handleNames()).toEqual(['Drag to reorder Bread', 'Drag to reorder Cheese', 'Drag to reorder Apples']);
  // A later Space does not drop the old keyboard move.
  await user.keyboard(' ');
  expect(spy).toHaveBeenCalledTimes(1);
});

test('a click on empty space cancels a keyboard move', async () => {
  const user = userEvent.setup();
  const onReorder = renderList();
  screen.getByRole('button', { name: 'Drag to reorder Apples' }).focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  await user.click(document.body);
  await waitFor(() => expect(handleNames()).toEqual(['Drag to reorder Apples', 'Drag to reorder Bread', 'Drag to reorder Cheese']));
  expect(screen.getByText(/Moving Apples was cancelled/)).toBeInTheDocument();
  expect(onReorder).not.toHaveBeenCalled();
});

test('a blur that leaves focus on the lifted handle (its own DOM move, a window blur) keeps the move', async () => {
  const user = userEvent.setup();
  const onReorder = renderList();
  const handle = screen.getByRole('button', { name: 'Drag to reorder Apples' });
  handle.focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  fireEvent.blur(handle, { relatedTarget: null });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(handle).toHaveFocus();
  expect(handleNames()).toEqual(['Drag to reorder Bread', 'Drag to reorder Apples', 'Drag to reorder Cheese']);
  await user.keyboard(' ');
  expect(onReorder).toHaveBeenCalledTimes(1);
  expect(onReorder.mock.calls[0][0].map((i: Item) => i.id)).toEqual(['b', 'a', 'c']);
});

test('the handle describes the keys it follows', () => {
  renderList();
  expect(screen.getByRole('button', { name: 'Drag to reorder Apples' })).toHaveAccessibleDescription(
    /Space or Enter to pick it up.*arrow keys.*Escape to cancel/,
  );
});
