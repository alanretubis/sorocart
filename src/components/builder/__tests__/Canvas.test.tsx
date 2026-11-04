import { render, screen, fireEvent } from '@testing-library/react';
import { Canvas } from '@/components/builder/Canvas';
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
