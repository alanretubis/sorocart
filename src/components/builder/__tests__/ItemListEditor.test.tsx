import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ItemListEditor } from '@/components/builder/settings/ItemListEditor';

interface Row {
  id: string;
  text: string;
}

const row = (id: string, text: string): Row => ({ id, text });
const nameOf = (r: Row, i: number) => r.text.trim() || `row ${i + 1}`;

const setup = (items: Row[], max = 5) => {
  const onChange = jest.fn();
  const renderItem = jest.fn((r: Row, update: (p: Partial<Row>) => void, i: number) => (
    <input aria-label={`Text for row ${i + 1}`} value={r.text} onChange={(e) => update({ text: e.target.value })} />
  ));
  render(
    <ItemListEditor<Row>
      label="Rows"
      items={items}
      max={max}
      addLabel="Add row"
      createItem={() => row('new', '')}
      itemName={nameOf}
      onChange={onChange}
      renderItem={renderItem}
    />
  );
  return { onChange, renderItem };
};

test('renders each item through renderItem in order', () => {
  setup([row('a', 'A'), row('b', 'B'), row('c', 'C')]);
  expect(screen.getByRole('heading', { name: 'Rows' })).toBeInTheDocument();
  const inputs = screen.getAllByRole('textbox');
  expect(inputs.map((i) => (i as HTMLInputElement).value)).toEqual(['A', 'B', 'C']);
});

test('add appends createItem() and calls onChange', () => {
  const items = [row('a', 'A')];
  const { onChange } = setup(items);
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  expect(onChange).toHaveBeenCalledWith([items[0], row('new', '')]);
  expect((onChange.mock.calls[0][0] as Row[])[0]).toBe(items[0]);
});

test('add is disabled at max and shows the limit text', () => {
  const { onChange } = setup([row('a', 'A'), row('b', 'B')], 2);
  const add = screen.getByRole('button', { name: 'Add row' });
  expect(add).toBeDisabled();
  expect(screen.getByText('Limit of 2 reached')).toBeVisible();
  expect(add).toHaveAccessibleDescription('Limit of 2 reached');
  fireEvent.click(add);
  expect(onChange).not.toHaveBeenCalled();
});

test('remove drops only that item and keeps the others\' ids', () => {
  const items = [row('a', 'A'), row('b', 'B'), row('c', 'C')];
  const { onChange } = setup(items);
  fireEvent.click(screen.getByRole('button', { name: 'Remove B' }));
  expect(onChange).toHaveBeenCalledWith([items[0], items[2]]);
  const next = onChange.mock.calls[0][0] as Row[];
  expect(next[0]).toBe(items[0]);
  expect(next[1]).toBe(items[2]);
});

test('more items than max render without crashing; add stays disabled and the limit shows', () => {
  const { onChange } = setup([row('a', 'A'), row('b', 'B'), row('c', 'C')], 2);
  expect(screen.getAllByRole('textbox')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Add row' })).toBeDisabled();
  expect(screen.getByText('Limit of 2 reached')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
  expect(onChange).not.toHaveBeenCalled();
});

describe('focus after a removal', () => {
  const Harness = () => {
    const [items, setItems] = useState<Row[]>([row('a', 'A'), row('b', 'B'), row('c', 'C')]);
    return (
      <ItemListEditor<Row>
        label="Rows"
        items={items}
        max={5}
        addLabel="Add row"
        createItem={() => row('new', '')}
        itemName={nameOf}
        onChange={setItems}
        renderItem={(r, update, i) => <input aria-label={`Text for row ${i + 1}`} value={r.text} onChange={(e) => update({ text: e.target.value })} />}
      />
    );
  };

  test('removing a row moves focus to the next row\'s drag handle', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove B' }));
    expect(screen.queryByText('B')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drag to reorder C' })).toHaveFocus();
  });

  test('removing the first of several focuses the new first handle', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    expect(screen.getByRole('button', { name: 'Drag to reorder B' })).toHaveFocus();
  });

  test('removing the last row focuses the add button', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove C' }));
    expect(screen.getByRole('button', { name: 'Add row' })).toHaveFocus();
  });

  test('removing the only row focuses the add button', async () => {
    const Single = () => {
      const [items, setItems] = useState<Row[]>([row('a', 'A')]);
      return (
        <ItemListEditor<Row> label="Rows" items={items} max={5} addLabel="Add row" createItem={() => row('new', '')} itemName={nameOf} onChange={setItems} renderItem={() => null} />
      );
    };
    render(<Single />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    expect(screen.getByRole('button', { name: 'Add row' })).toHaveFocus();
  });
});

test('editing through update patches only that item', () => {
  const items = [row('a', 'A'), row('b', 'B')];
  const { onChange } = setup(items);
  fireEvent.change(screen.getByLabelText('Text for row 2'), { target: { value: 'Bee' } });
  const next = onChange.mock.calls[0][0] as Row[];
  expect(next).toEqual([row('a', 'A'), row('b', 'Bee')]);
  expect(next[0]).toBe(items[0]);
});

test('reordering by keyboard calls onChange with the new order and the same item objects', async () => {
  const items = [row('a', 'A'), row('b', 'B'), row('c', 'C')];
  const { onChange } = setup(items);
  const user = userEvent.setup();
  screen.getByRole('button', { name: 'Drag to reorder A' }).focus();
  await user.keyboard(' ');
  await user.keyboard('{ArrowDown}');
  await user.keyboard(' ');
  expect(onChange).toHaveBeenCalledTimes(1);
  const next = onChange.mock.calls[0][0] as Row[];
  expect(next.map((r) => r.id)).toEqual(['b', 'a', 'c']);
  expect(next[0]).toBe(items[1]);
  expect(next[1]).toBe(items[0]);
});

test('each control has a unique accessible name built from itemName', () => {
  setup([row('a', 'Alpha'), row('b', ''), row('c', '')]);
  expect(screen.getByRole('button', { name: 'Remove Alpha' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove row 2' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove row 3' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Drag to reorder Alpha' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Drag to reorder row 2' })).toBeInTheDocument();
  const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
  expect(new Set(names).size).toBe(names.length);
});

test('typing in an item\'s field keeps focus when the parent re-renders with the patched item', async () => {
  const Harness = () => {
    const [items, setItems] = useState<Row[]>([row('a', ''), row('b', 'B')]);
    return (
      <ItemListEditor<Row>
        label="Rows"
        items={items}
        max={5}
        addLabel="Add row"
        createItem={() => row('new', '')}
        itemName={nameOf}
        onChange={setItems}
        renderItem={(r, update, i) => (
          <input aria-label={`Text for row ${i + 1}`} value={r.text} onChange={(e) => update({ text: e.target.value })} />
        )}
      />
    );
  };
  render(<Harness />);
  const user = userEvent.setup();
  const input = screen.getByLabelText('Text for row 1');
  await user.click(input);
  await user.keyboard('hey');
  const after = screen.getByLabelText('Text for row 1');
  expect(after).toBe(input);
  expect(after).toHaveFocus();
  expect(after).toHaveValue('hey');
});
