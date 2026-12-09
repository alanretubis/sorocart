import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { ProductManagerPanel as ProductManager } from '@/components/builder/ProductManager';
import { ProductDTO } from '@/types/product';

jest.mock('sonner', () => ({ ...jest.requireActual('sonner'), toast: jest.fn() }));
const mockToast = jest.mocked(toast);
beforeEach(() => mockToast.mockClear());

const product: ProductDTO = {
  id: 'p1',
  name: 'Mug',
  description: null,
  priceAmount: 5,
  priceAssetCode: 'XLM',
  imageUrl: null,
  inventory: 10,
  lowStockThreshold: 5,
} as ProductDTO;

const setup = (removeProduct = jest.fn().mockResolvedValue(undefined)) => {
  render(
    <ProductManager products={[product]} isLoading={false} addProduct={jest.fn()} removeProduct={removeProduct} />,
  );
  return { removeProduct };
};

test('Delete asks first and Cancel makes no removeProduct call', async () => {
  const { removeProduct } = setup();
  const trigger = screen.getByRole('button', { name: 'Delete' });
  await userEvent.click(trigger);
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete this product?' });
  expect(dialog).toHaveTextContent('This cannot be undone.');
  expect(removeProduct).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(removeProduct).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test('Confirming removes the product once', async () => {
  const { removeProduct } = setup();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete product' }));
  expect(removeProduct).toHaveBeenCalledTimes(1);
  expect(removeProduct).toHaveBeenCalledWith('p1');
});

test('every form field is reachable by its label', () => {
  setup();
  for (const label of ['Name', 'Description', 'Price Amount', 'Asset', 'Image URL', 'Inventory', 'Low Stock Threshold']) {
    expect(screen.getByLabelText(label)).toBeInTheDocument();
  }
  expect(screen.getByRole('button', { name: 'Add Product' })).toBeInTheDocument();
});

test('adding a product submits the labelled values', async () => {
  const addProduct = jest.fn().mockResolvedValue(undefined);
  render(<ProductManager products={[]} isLoading={false} addProduct={addProduct} removeProduct={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Name'), 'Tea');
  await userEvent.type(screen.getByLabelText('Price Amount'), '3');
  await userEvent.click(screen.getByRole('button', { name: 'Add Product' }));
  expect(addProduct).toHaveBeenCalledWith(expect.objectContaining({ name: 'Tea', priceAmount: 3, priceAssetCode: 'XLM' }));
});

test('a failed delete shows an alert', async () => {
  const removeProduct = jest.fn().mockRejectedValue(new Error('Could not delete'));
  render(<ProductManager products={[product]} isLoading={false} addProduct={jest.fn()} removeProduct={removeProduct} />);
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete product' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete');
});

// ---- Remove sample products ----

const named = (id: string, name: string): ProductDTO => ({ ...product, id, name });

const mixed = (): ProductDTO[] => [
  named('s1', 'Sample: Shirt'),
  named('o1', 'Mug'),
  named('s2', 'Sample: Socks'),
  named('o2', 'sample: x'),
  named('o3', 'Sampler'),
  named('o4', 'My Sample: x'),
  named('s3', 'Sample: Hat'),
];

// Removes from its own list, as the page's useProducts does, so the button can disappear.
function SamplesHarness({ initial, remove }: { initial: ProductDTO[]; remove: (id: string) => Promise<void> }) {
  const [products, setProducts] = useState(initial);
  return (
    <ProductManager
      products={products}
      isLoading={false}
      addProduct={jest.fn()}
      removeProduct={async (id) => {
        await remove(id);
        setProducts((prev) => prev.filter((p) => p.id !== id));
      }}
    />
  );
}

const removeSamplesButton = () => screen.queryByRole('button', { name: 'Remove sample products' });

test('the Remove sample products button appears only with sample products', () => {
  const { rerender } = render(
    <ProductManager products={[product, named('o2', 'sample: x'), named('o3', 'Sampler'), named('o4', 'My Sample: x')]} isLoading={false} addProduct={jest.fn()} removeProduct={jest.fn()} />,
  );
  expect(removeSamplesButton()).not.toBeInTheDocument();
  rerender(<ProductManager products={[product, named('s1', 'Sample: Shirt')]} isLoading={false} addProduct={jest.fn()} removeProduct={jest.fn()} />);
  expect(removeSamplesButton()).toBeInTheDocument();
  rerender(<ProductManager products={[]} isLoading={false} addProduct={jest.fn()} removeProduct={jest.fn()} />);
  expect(removeSamplesButton()).not.toBeInTheDocument();
});

test('the dialog names the count and says only "Sample: " products go', async () => {
  render(<SamplesHarness initial={mixed()} remove={jest.fn().mockResolvedValue(undefined)} />);
  await userEvent.click(removeSamplesButton()!);
  const dialog = await screen.findByRole('alertdialog', { name: 'Remove 3 sample products?' });
  expect(dialog).toHaveTextContent('Only products whose names start with "Sample: " are deleted. Your other products stay.');
});

test('confirming removes exactly the "Sample: " products, in order, keeps others, toasts and focuses the heading', async () => {
  const remove = jest.fn().mockResolvedValue(undefined);
  render(<SamplesHarness initial={mixed()} remove={remove} />);
  await userEvent.click(removeSamplesButton()!);
  await userEvent.click(await screen.findByRole('button', { name: 'Remove 3 sample products' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Removed 3 sample products'));
  expect(remove.mock.calls.map((c) => c[0])).toEqual(['s1', 's2', 's3']);
  for (const name of ['Mug', 'sample: x', 'Sampler', 'My Sample: x']) expect(screen.getByText(name)).toBeInTheDocument();
  expect(screen.queryByText(/^Sample: /)).not.toBeInTheDocument();
  expect(removeSamplesButton()).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Product catalog' })).toHaveFocus();
});

test('a failing removal continues with the rest and reports the failures', async () => {
  const remove = jest.fn((id: string) => (id === 's2' ? Promise.reject(new Error('nope')) : Promise.resolve()));
  render(<SamplesHarness initial={mixed()} remove={remove} />);
  await userEvent.click(removeSamplesButton()!);
  await userEvent.click(await screen.findByRole('button', { name: 'Remove 3 sample products' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Removed 2 sample products. 1 sample product could not be removed.'));
  expect(remove).toHaveBeenCalledTimes(3);
  expect(screen.getByText('Sample: Socks')).toBeInTheDocument();
  expect(removeSamplesButton()).toBeInTheDocument();
});

test('one sample product is named in the singular', async () => {
  render(<SamplesHarness initial={[product, named('s1', 'Sample: Shirt')]} remove={jest.fn().mockResolvedValue(undefined)} />);
  await userEvent.click(removeSamplesButton()!);
  await screen.findByRole('alertdialog', { name: 'Remove 1 sample product?' });
  await userEvent.click(screen.getByRole('button', { name: 'Remove 1 sample product' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Removed 1 sample product'));
});

test('cancel removes nothing', async () => {
  const remove = jest.fn().mockResolvedValue(undefined);
  render(<SamplesHarness initial={mixed()} remove={remove} />);
  const trigger = removeSamplesButton()!;
  await userEvent.click(trigger);
  await screen.findByRole('alertdialog');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(remove).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getAllByText(/^Sample: /)).toHaveLength(3);
  expect(trigger).toHaveFocus();
});

test('the Remove sample products button is disabled while removal runs, and enabled again after a failure', async () => {
  let release: () => void = () => undefined;
  const first = new Promise<void>((_resolve, reject) => {
    release = () => reject(new Error('nope'));
  });
  const remove = jest.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
  render(<SamplesHarness initial={mixed()} remove={remove} />);
  await userEvent.click(removeSamplesButton()!);
  await userEvent.click(await screen.findByRole('button', { name: 'Remove 3 sample products' }));
  await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
  expect(removeSamplesButton()).toBeDisabled();
  release();
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Removed 2 sample products. 1 sample product could not be removed.'));
  // The one that failed is still there, and the button works again.
  expect(removeSamplesButton()).toBeEnabled();
  expect(remove).toHaveBeenCalledTimes(3);
});

describe('merchandising and editing', () => {
  const setupEdit = (updateProduct = jest.fn().mockResolvedValue(undefined), addProduct = jest.fn().mockResolvedValue(undefined)) => {
    render(<ProductManager products={[{ ...product, category: 'Mugs', featured: false, compareAtPrice: null }]} isLoading={false} addProduct={addProduct} updateProduct={updateProduct} removeProduct={jest.fn()} />);
    return { updateProduct, addProduct };
  };

  test('new products can carry a category, featured flag and compare-at price', async () => {
    const { addProduct } = setupEdit();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Name'), 'Hat');
    await user.type(screen.getByLabelText('Price Amount'), '10');
    await user.type(screen.getByLabelText('Category'), ' Hats ');
    await user.type(screen.getByLabelText('Compare-at price'), '15');
    await user.click(screen.getByRole('switch', { name: 'Featured product' }));
    await user.click(screen.getByRole('button', { name: 'Add Product' }));
    expect(addProduct).toHaveBeenCalledWith(expect.objectContaining({ name: 'Hat', category: 'Hats', compareAtPrice: 15, featured: true }));
  });

  test('a compare-at price at or below the price is rejected inline and nothing is sent', async () => {
    const { addProduct } = setupEdit();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Name'), 'Hat');
    await user.type(screen.getByLabelText('Price Amount'), '10');
    await user.type(screen.getByLabelText('Compare-at price'), '10');
    await user.click(screen.getByRole('button', { name: 'Add Product' }));
    expect(screen.getByText('Compare-at price must be greater than the price')).toBeInTheDocument();
    expect(addProduct).not.toHaveBeenCalled();
  });

  test('Edit loads the product, saves changes through updateProduct and returns to add mode', async () => {
    const { updateProduct, addProduct } = setupEdit();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit Mug' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Mug');
    expect(screen.getByLabelText('Category')).toHaveValue('Mugs');
    expect(screen.getByLabelText('Inventory')).toHaveValue(10);
    await user.clear(screen.getByLabelText('Category'));
    await user.type(screen.getByLabelText('Category'), 'Drinkware');
    await user.type(screen.getByLabelText('Compare-at price'), '8');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(addProduct).not.toHaveBeenCalled();
    expect(updateProduct).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'Mug', category: 'Drinkware', compareAtPrice: 8, priceAmount: 5, inventory: 10, featured: false }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add Product' })).toBeInTheDocument());
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  test('clearing compare-at sends null; a failed save keeps the entered values and shows the error', async () => {
    const updateProduct = jest.fn().mockRejectedValue(new Error('Product not found'));
    setupEdit(updateProduct);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit Mug' }));
    await user.clear(screen.getByLabelText('Category'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateProduct).toHaveBeenCalledWith('p1', expect.objectContaining({ category: null, compareAtPrice: null }));
    expect(await screen.findByText('Product not found')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Mug');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  test('a save in flight cannot be submitted twice', async () => {
    let finish!: () => void;
    const updateProduct = jest.fn(() => new Promise<void>((r) => { finish = r; }));
    setupEdit(updateProduct);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit Mug' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(updateProduct).toHaveBeenCalledTimes(1);
    finish();
  });

  test('Cancel leaves edit mode without saving, and says product changes are live', async () => {
    const { updateProduct } = setupEdit();
    const user = userEvent.setup();
    expect(screen.getByText(/Publish only controls layout/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Mug' }));
    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));
    expect(updateProduct).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Add Product' })).toBeInTheDocument();
  });

  test('a shown compare-at error clears while typing a valid value, before any blur', async () => {
    setupEdit();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Price Amount'), '10');
    await user.type(screen.getByLabelText('Compare-at price'), '10');
    await user.tab();
    expect(screen.getByText('Compare-at price must be greater than the price')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Compare-at price'), '5');
    expect(screen.queryByText('Compare-at price must be greater than the price')).not.toBeInTheDocument();
  });
});

describe('search, filters and long text', () => {
  const catalog: ProductDTO[] = [
    { ...product, id: 'a', name: 'Blue Mug', description: 'Holds hot tea', category: 'Kitchen', featured: true, compareAtPrice: 9, priceAmount: 5 },
    { ...product, id: 'b', name: 'Frying pan', description: null, category: 'kitchen', inventory: 2, lowStockThreshold: 5 },
    { ...product, id: 'c', name: 'Sun Hat', description: null, category: 'Clothing', inventory: 0 },
    { ...product, id: 'd', name: 'Pen', description: null, category: null },
  ];
  const renderList = () => render(<ProductManager products={catalog} isLoading={false} addProduct={jest.fn()} updateProduct={jest.fn()} removeProduct={jest.fn()} />);
  const names = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('p.font-medium')?.textContent);

  test('search filters by name, description and category as you type, and reports the count', async () => {
    renderList();
    expect(screen.getByText('4 products')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search products'), 'tea');
    expect(names()).toEqual(['Blue Mug']);
    expect(screen.getByText('Showing 1 of 4 products')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search products'));
    await userEvent.type(screen.getByLabelText('Search products'), 'CLOTHING');
    expect(names()).toEqual(['Sun Hat']);
  });

  test('the switches narrow to featured and on-sale products', async () => {
    renderList();
    await userEvent.click(screen.getByRole('switch', { name: 'Featured only' }));
    expect(names()).toEqual(['Blue Mug']);
    await userEvent.click(screen.getByRole('switch', { name: 'Featured only' }));
    await userEvent.click(screen.getByRole('switch', { name: 'On sale only' }));
    expect(names()).toEqual(['Blue Mug']);
  });

  test('the category and stock filters work, and one category covers case variants', async () => {
    renderList();
    await userEvent.click(screen.getByLabelText('Category filter'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['All categories', 'Clothing', 'Kitchen', 'Uncategorized']);
    await userEvent.click(screen.getByRole('option', { name: 'Kitchen' }));
    expect(names()).toEqual(['Blue Mug', 'Frying pan']);
    await userEvent.click(screen.getByLabelText('Stock filter'));
    await userEvent.click(screen.getByRole('option', { name: 'Low stock' }));
    expect(names()).toEqual(['Frying pan']);
  });

  test('no matches shows a message with a way back; Clear filters restores the list', async () => {
    renderList();
    await userEvent.type(screen.getByLabelText('Search products'), 'zzz');
    expect(screen.getByText('No products match your search or filters.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(names()).toHaveLength(4);
    expect(screen.getByLabelText('Search products')).toHaveValue('');
  });

  test('a filtered-out product can still be edited from the form that is already open', async () => {
    const updateProduct = jest.fn().mockResolvedValue(undefined);
    render(<ProductManager products={catalog} isLoading={false} addProduct={jest.fn()} updateProduct={updateProduct} removeProduct={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Pen' }));
    await userEvent.type(screen.getByLabelText('Search products'), 'zzz');
    expect(screen.getByLabelText('Name')).toHaveValue('Pen');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateProduct).toHaveBeenCalledWith('d', expect.objectContaining({ name: 'Pen' }));
  });

  test('search and filters are hidden while loading or with no products', () => {
    const { rerender } = render(<ProductManager products={[]} isLoading={false} addProduct={jest.fn()} removeProduct={jest.fn()} />);
    expect(screen.queryByLabelText('Search products')).not.toBeInTheDocument();
    rerender(<ProductManager products={catalog} isLoading addProduct={jest.fn()} removeProduct={jest.fn()} />);
    expect(screen.queryByLabelText('Search products')).not.toBeInTheDocument();
  });

  test('a category filter whose products are gone resets instead of hiding everything', async () => {
    const { rerender } = renderList();
    await userEvent.click(screen.getByLabelText('Category filter'));
    await userEvent.click(screen.getByRole('option', { name: 'Clothing' }));
    expect(names()).toEqual(['Sun Hat']);
    rerender(<ProductManager products={catalog.filter((p) => p.id !== 'c')} isLoading={false} addProduct={jest.fn()} removeProduct={jest.fn()} />);
    expect(names()).toHaveLength(3);
  });

  test('the description is a multi-line text area with a character count and the server limit', async () => {
    renderList();
    const description = screen.getByLabelText('Description');
    expect(description.tagName).toBe('TEXTAREA');
    expect(description).toHaveAttribute('maxlength', '5000');
    await userEvent.type(description, 'line one{enter}line two');
    expect(description).toHaveValue('line one\nline two');
    expect(screen.getByText('17 / 5000')).toBeInTheDocument();
  });

  test('the multi-line description is submitted as typed', async () => {
    const addProduct = jest.fn().mockResolvedValue(undefined);
    render(<ProductManager products={[]} isLoading={false} addProduct={addProduct} removeProduct={jest.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Tea');
    await userEvent.type(screen.getByLabelText('Description'), 'Loose leaf{enter}Second line');
    await userEvent.type(screen.getByLabelText('Price Amount'), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Add Product' }));
    expect(addProduct).toHaveBeenCalledWith(expect.objectContaining({ description: 'Loose leaf\nSecond line' }));
  });
});
