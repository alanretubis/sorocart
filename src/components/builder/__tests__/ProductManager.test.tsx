import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProductManager } from '@/components/builder/ProductManager';
import { ProductDTO } from '@/types/product';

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
