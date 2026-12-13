import { fireEvent, render, screen, within } from '@testing-library/react';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { createComponent } from '@/lib/storeContent';
import { ProductRowProps, StoreComponent } from '@/types/store';
import { ProductDTO } from '@/types/product';

const theme = THEME_PRESETS[0].theme;

const product = (id: string, extra: Partial<ProductDTO> = {}): ProductDTO => ({
  id,
  name: `Product ${id}`,
  description: null,
  priceAmount: 5,
  priceAssetCode: 'XLM',
  imageUrl: null,
  inventory: 10,
  lowStockThreshold: 2,
  ...extra,
});
const PRODUCTS = ['a', 'b', 'c', 'd'].map((id) => product(id));

type Row = Extract<StoreComponent, { type: 'PRODUCT_ROW' }>;
const rowOf = (props: Partial<ProductRowProps> = {}): Row => {
  const base = createComponent('PRODUCT_ROW', 'r1', 0) as Row;
  return { ...base, props: { ...base.props, ...props } };
};

const renderBlock = (component: Row, over: { products?: ProductDTO[]; loading?: boolean; interactive?: boolean } = {}) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={over.products ?? PRODUCTS}
      productsLoading={over.loading ?? false}
      pages={[]}
      basePath="/s/gabc"
      interactive={over.interactive ?? true}
    />,
  );

const shown = () => screen.queryAllByText(/^Product [a-z]$/).map((e) => e.textContent);

describe('ProductRowBlock', () => {
  test('all shows the first limit products in the store order', () => {
    renderBlock(rowOf({ limit: 3 }));
    expect(shown()).toEqual(['Product a', 'Product b', 'Product c']);
  });

  test('a limit above the product count shows only the products there are', () => {
    renderBlock(rowOf({ limit: 12 }), { products: PRODUCTS.slice(0, 3) });
    expect(shown()).toHaveLength(3);
  });

  test('picked shows picked products in pick order and skips missing ids', () => {
    renderBlock(rowOf({ source: 'picked', productIds: ['c', 'gone', 'a'] }));
    expect(shown()).toEqual(['Product c', 'Product a']);
  });

  test('picked respects the limit', () => {
    renderBlock(rowOf({ source: 'picked', productIds: ['d', 'c', 'b', 'a'], limit: 2 }));
    expect(shown()).toEqual(['Product d', 'Product c']);
  });

  test('renders nothing when no products remain', () => {
    const { container, unmount } = renderBlock(rowOf({ source: 'picked', productIds: ['gone'] }));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    unmount();
    const empty = renderBlock(rowOf(), { products: [] });
    expect(empty.container.firstElementChild).toBeEmptyDOMElement();
  });

  test('on the canvas an empty row shows a placeholder', () => {
    renderBlock(rowOf({ source: 'picked', productIds: [] }), { interactive: false });
    expect(screen.getByText(/product row/i)).toBeInTheDocument();
  });

  test('the cards sit in a labelled scrolling region and have a fixed width', () => {
    const { container } = renderBlock(rowOf());
    expect(screen.getByRole('region', { name: 'Featured products' })).toBeInTheDocument();
    const card = screen.getByText('Product a').closest('[data-row-card]');
    expect(card).toHaveClass('w-56', 'shrink-0', 'snap-start');
    expect(container.querySelectorAll('[data-row-card]')).toHaveLength(4);
  });

  test('a row with no heading still has a region name', () => {
    renderBlock(rowOf({ heading: '' }));
    expect(screen.getByRole('region', { name: 'Products' })).toBeInTheDocument();
  });

  test('See all points at the results page and is hidden when off', () => {
    const { unmount } = renderBlock(rowOf());
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/s/gabc/products');
    unmount();
    renderBlock(rowOf({ showSeeAll: false }));
    expect(screen.queryByRole('link', { name: 'See all' })).not.toBeInTheDocument();
  });

  test('See all uses the owner label and is empty-safe', () => {
    const { unmount } = renderBlock(rowOf({ seeAllLabel: 'Browse everything' }));
    expect(screen.getByRole('link', { name: 'Browse everything' })).toBeInTheDocument();
    unmount();
    renderBlock(rowOf({ seeAllLabel: '  ' }));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('on the canvas See all is not a link', () => {
    renderBlock(rowOf(), { interactive: false });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('See all')).toBeInTheDocument();
  });

  test('loading shows skeleton cards, not an empty heading', () => {
    renderBlock(rowOf(), { products: [], loading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Loading products');
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Product [a-z]$/)).not.toBeInTheDocument();
  });

  test('owner text stays literal', () => {
    renderBlock(rowOf({ heading: '<b>hi</b>' }));
    expect(screen.getByText('<b>hi</b>')).toBeInTheDocument();
  });
});

describe('ProductRowSettings', () => {
  const setup = (component: Row, products: ProductDTO[] = PRODUCTS) => {
    const onChange = jest.fn();
    const utils = render(<BlockSettings component={component} pages={[]} products={products} onChange={onChange} />);
    return { onChange, ...utils };
  };
  const lastProps = (onChange: jest.Mock): ProductRowProps => {
    const c = onChange.mock.calls[onChange.mock.calls.length - 1][0] as Row;
    return c.props;
  };

  test('the checklist is hidden for source all', () => {
    setup(rowOf());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('the checklist lists the store products and picking updates productIds in pick order', () => {
    const { onChange, rerender } = setup(rowOf({ source: 'picked' }));
    const group = screen.getByRole('group', { name: 'Products to show' });
    expect(within(group).getAllByRole('checkbox')).toHaveLength(4);
    fireEvent.click(screen.getByLabelText(/Product c/));
    expect(lastProps(onChange).productIds).toEqual(['c']);
    rerender(<BlockSettings component={rowOf({ source: 'picked', productIds: ['c'] })} pages={[]} products={PRODUCTS} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(/Product a/));
    expect(lastProps(onChange).productIds).toEqual(['c', 'a']);
  });

  test('each checkbox label shows the name and the price', () => {
    setup(rowOf({ source: 'picked' }), [product('a', { priceAmount: 12.5, priceAssetCode: 'USDC' })]);
    expect(screen.getByLabelText('Product a, 12.5 USDC')).toBeInTheDocument();
  });

  test('unticking removes the id', () => {
    const { onChange } = setup(rowOf({ source: 'picked', productIds: ['c', 'a', 'b'] }));
    expect(screen.getByLabelText(/Product a/)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/Product a/));
    expect(lastProps(onChange).productIds).toEqual(['c', 'b']);
  });

  test('a store with no products shows a note instead of an empty list', () => {
    setup(rowOf({ source: 'picked' }), []);
    expect(screen.getByText('No products yet')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('unticked boxes disable at the pick limit but ticked ones stay usable', () => {
    const many = Array.from({ length: 26 }, (_, i) => product(`p${i}`, { name: `Item ${i}` }));
    const ids = many.slice(0, 24).map((p) => p.id);
    setup(rowOf({ source: 'picked', productIds: ids }), many);
    expect(screen.getByLabelText(/Item 25/)).toBeDisabled();
    expect(screen.getByLabelText(/Item 0,/)).toBeEnabled();
    expect(screen.getByText(/limit of 24/i)).toBeInTheDocument();
  });

  test('ids of deleted products do not count toward the pick limit', () => {
    const many = Array.from({ length: 26 }, (_, i) => product(`p${i}`, { name: `Item ${i}` }));
    const ids = [...many.slice(0, 23).map((p) => p.id), 'gone'];
    setup(rowOf({ source: 'picked', productIds: ids }), many);
    expect(ids).toHaveLength(24);
    expect(screen.getByLabelText(/Item 25/)).toBeEnabled();
    expect(screen.getByText(/23 of 24 picked/)).toBeInTheDocument();
    expect(screen.queryByText(/Limit of 24 reached/)).not.toBeInTheDocument();
  });

  test('24 live picks disable the unticked boxes and keep the ticked ones usable', () => {
    const many = Array.from({ length: 26 }, (_, i) => product(`p${i}`, { name: `Item ${i}` }));
    setup(rowOf({ source: 'picked', productIds: many.slice(0, 24).map((p) => p.id) }), many);
    expect(screen.getByLabelText(/Item 25/)).toBeDisabled();
    expect(screen.getByLabelText(/Item 3,/)).toBeEnabled();
    expect(screen.getByText(/24 of 24 picked/)).toBeInTheDocument();
  });

  test('a toggle after deletions drops the stale ids and keeps the tick order of the live ones', () => {
    const { onChange, rerender } = setup(rowOf({ source: 'picked', productIds: ['c', 'gone', 'a'] }));
    fireEvent.click(screen.getByLabelText(/Product b/));
    expect(lastProps(onChange).productIds).toEqual(['c', 'a', 'b']);
    rerender(<BlockSettings component={rowOf({ source: 'picked', productIds: ['c', 'gone', 'a'] })} pages={[]} products={PRODUCTS} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(/Product a/));
    expect(lastProps(onChange).productIds).toEqual(['c']);
  });

  test('when every pick is stale the owner can pick again', () => {
    const { onChange } = setup(rowOf({ source: 'picked', productIds: ['x', 'y'] }));
    expect(screen.getByText(/0 of 24 picked/)).toBeInTheDocument();
    PRODUCTS.forEach((p) => expect(screen.getByLabelText(new RegExp(p.name))).toBeEnabled());
    fireEvent.click(screen.getByLabelText(/Product a/));
    expect(lastProps(onChange).productIds).toEqual(['a']);
  });

  test('with an empty products list nothing can be toggled, so picks are never wiped', () => {
    const { onChange } = setup(rowOf({ source: 'picked', productIds: ['c', 'a'] }), []);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('typing in the heading and label updates the props', () => {
    const { onChange } = setup(rowOf());
    fireEvent.change(screen.getByLabelText('Heading'), { target: { value: 'Deals' } });
    expect(lastProps(onChange).heading).toBe('Deals');
    fireEvent.change(screen.getByLabelText('See all label'), { target: { value: 'More' } });
    expect(lastProps(onChange).seeAllLabel).toBe('More');
  });

  test('the See all switch updates showSeeAll', () => {
    const { onChange } = setup(rowOf());
    fireEvent.click(screen.getByRole('switch', { name: 'Show a See all link' }));
    expect(lastProps(onChange).showSeeAll).toBe(false);
  });

  test('no products prop defaults to an empty store', () => {
    render(<BlockSettings component={rowOf({ source: 'picked' })} pages={[]} onChange={jest.fn()} />);
    expect(screen.getByText('No products yet')).toBeInTheDocument();
  });
});
