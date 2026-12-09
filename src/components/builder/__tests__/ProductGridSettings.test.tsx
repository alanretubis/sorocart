import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProductGridSettings } from '@/components/builder/settings/ProductGridSettings';
import { createComponent } from '@/lib/storeContent';
import { ProductDTO } from '@/types/product';
import { StoreComponent } from '@/types/store';

const item = (id: string, category: string | null): ProductDTO => ({ id, name: id, description: null, priceAmount: 1, priceAssetCode: 'XLM', imageUrl: null, inventory: 1, lowStockThreshold: 1, category });
type Grid = Extract<StoreComponent, { type: 'PRODUCT_GRID' }>;
const base = createComponent('PRODUCT_GRID', 'g', 0) as Grid;

const setup = (props: Partial<Grid['props']> = {}, products: ProductDTO[] = []) => {
  const onChange = jest.fn();
  render(<ProductGridSettings component={{ ...base, props: { ...base.props, ...props } }} pages={[]} products={products} onChange={onChange} />);
  return onChange;
};
const lastProps = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1][0].props;

test('controls are labelled and the category picker appears only for the category source', () => {
  setup();
  for (const l of ['Products shown', 'Order', 'Maximum products (optional)']) expect(screen.getByLabelText(l)).toBeInTheDocument();
  expect(screen.queryByLabelText('Category')).not.toBeInTheDocument();
});

test('choosing featured stores source only', async () => {
  const onChange = setup();
  await userEvent.click(screen.getByLabelText('Products shown'));
  await userEvent.click(await screen.findByRole('option', { name: 'Featured products' }));
  expect(lastProps(onChange)).toEqual({ heading: '', showSearch: true, source: 'featured' });
});

test('choosing a category selects the first available label', async () => {
  const onChange = setup({}, [item('1', 'mugs'), item('2', 'Mugs'), item('3', 'Hats')]);
  await userEvent.click(screen.getByLabelText('Products shown'));
  await userEvent.click(await screen.findByRole('option', { name: 'One category' }));
  expect(lastProps(onChange)).toMatchObject({ source: 'category', category: 'Hats' });
});

test('a saved category with no products stays visible instead of being replaced', () => {
  setup({ source: 'category', category: 'Gone' }, [item('1', 'Hats')]);
  expect(screen.getByLabelText('Category')).toHaveTextContent('Gone (no products)');
});

test('an out-of-range limit shows an error; a valid one is stored', async () => {
  const onChange = setup();
  const limit = screen.getByLabelText('Maximum products (optional)');
  await userEvent.type(limit, '99');
  expect(screen.getByText(/Enter a whole number from 1 to 48/)).toBeInTheDocument();
  for (const [props] of onChange.mock.calls) expect(props.props.limit === undefined || props.props.limit <= 48).toBe(true);
  await userEvent.clear(limit);
  await userEvent.type(limit, '12');
  expect(lastProps(onChange)).toMatchObject({ limit: 12 });
});

test('typing past a saved limit into an invalid value keeps the saved limit; clearing removes it', async () => {
  // Saved 8; typing "0" makes "80". The draft must not silently become uncapped.
  const onChange = setup({ limit: 8 });
  const limit = screen.getByLabelText('Maximum products (optional)');
  await userEvent.type(limit, '0');
  expect(screen.getByText(/Enter a whole number from 1 to 48/)).toBeInTheDocument();
  for (const [next] of onChange.mock.calls) expect(next.props.limit).toBe(8);
  await userEvent.clear(limit);
  expect(lastProps(onChange)).not.toHaveProperty('limit');
});
