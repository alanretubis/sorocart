'use client';

import React, { useState } from 'react';
import { ProductDTO } from '@/types/product';
import { UseProductsResult } from '@/hooks/useProducts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

// Products state is owned by a single useProducts() call in src/app/page.tsx
// and shared with the canvas ProductGridBlock, so adds/deletes here show up
// in the live preview immediately.
interface Props {
  products: ProductDTO[];
  isLoading: boolean;
  addProduct: UseProductsResult['addProduct'];
  removeProduct: UseProductsResult['removeProduct'];
}

const validatePrice = (value: string): string | null => {
  const parsedPrice = Number(value);
  if (!(Number.isFinite(parsedPrice) && parsedPrice > 0)) {
    return 'Price must be a number greater than 0';
  }
  return null;
};

const validateInventory = (value: string): string | null => {
  const parsedInventory = value.trim() === '' ? 0 : Number(value);
  if (!(Number.isInteger(parsedInventory) && parsedInventory >= 0)) {
    return 'Inventory must be a whole number of 0 or more';
  }
  return null;
};

const validateLowStockThreshold = (value: string): string | null => {
  const parsedLowStockThreshold = value.trim() === '' ? 5 : Number(value);
  if (!(Number.isInteger(parsedLowStockThreshold) && parsedLowStockThreshold >= 0)) {
    return 'Low stock threshold must be a whole number of 0 or more';
  }
  return null;
};

export const ProductManager = ({ products, isLoading, addProduct, removeProduct }: Props) => {

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceAmount, setPriceAmount] = useState('');
  const [priceAssetCode, setPriceAssetCode] = useState('XLM');
  const [imageUrl, setImageUrl] = useState('');
  const [inventory, setInventory] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [priceError, setPriceError] = useState<string | null>(null);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [lowStockThresholdError, setLowStockThresholdError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const resetForm = () => {
    setName('');
    setDescription('');
    setPriceAmount('');
    setPriceAssetCode('XLM');
    setImageUrl('');
    setInventory('0');
    setLowStockThreshold('5');
    setPriceError(null);
    setInventoryError(null);
    setLowStockThresholdError(null);
    setSubmitError(null);
  };

  const handleDelete = async (productId: string) => {
    setDeleteError(null);
    try {
      await removeProduct(productId);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete product');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const priceValidationError = validatePrice(priceAmount);
    setPriceError(priceValidationError);
    if (priceValidationError) return;

    const inventoryValidationError = validateInventory(inventory);
    setInventoryError(inventoryValidationError);
    if (inventoryValidationError) return;

    const lowStockThresholdValidationError = validateLowStockThreshold(lowStockThreshold);
    setLowStockThresholdError(lowStockThresholdValidationError);
    if (lowStockThresholdValidationError) return;

    const parsedPrice = Number(priceAmount);
    const parsedInventory = inventory.trim() === '' ? 0 : Number(inventory);
    const parsedLowStockThreshold = lowStockThreshold.trim() === '' ? 5 : Number(lowStockThreshold);

    try {
      await addProduct({
        name,
        description: description.trim() === '' ? null : description,
        priceAmount: parsedPrice,
        priceAssetCode: priceAssetCode.trim() === '' ? 'XLM' : priceAssetCode,
        imageUrl: imageUrl.trim() === '' ? null : imageUrl,
        inventory: parsedInventory,
        lowStockThreshold: parsedLowStockThreshold,
      });
      resetForm();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to add product');
    }
  };

  return (
    <Card className="p-6 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Manage Products</h3>

      {deleteError && <p className="text-xs text-red-500 mb-2">{deleteError}</p>}

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading products...</p>
      ) : products.length === 0 ? (
        <p className="text-sm text-slate-500 mb-4">No products yet.</p>
      ) : (
        <ul className="flex flex-col gap-3 mb-4">
          {products.map((product) => (
            <li key={product.id} className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg border border-slate-200">
              {product.imageUrl ? (
                <img src={product.imageUrl} alt={product.name} className="w-10 h-10 object-cover rounded" />
              ) : (
                <div className="w-10 h-10 bg-slate-200 rounded flex items-center justify-center text-[10px] text-slate-400">
                  N/A
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-800 truncate">{product.name}</p>
                <p className="text-xs text-slate-500">
                  {product.priceAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7 })} {product.priceAssetCode} · Inventory: {product.inventory}
                </p>
                {product.inventory === 0 ? (
                  <span className="text-xs text-red-600 font-medium">Out of stock</span>
                ) : product.inventory <= product.lowStockThreshold ? (
                  <span className="text-xs text-amber-600 font-medium">Low stock</span>
                ) : null}
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="text-xs text-red-500 hover:text-red-700 font-medium">
                    Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this product?</AlertDialogTitle>
                    <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => handleDelete(product.id)}>
                      Delete product
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 border-t border-slate-200 pt-4">
        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Description</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <label className="text-xs font-medium text-slate-500 block mb-1">Price Amount</label>
            <input
              type="number"
              value={priceAmount}
              onChange={(e) => setPriceAmount(e.target.value)}
              onBlur={() => setPriceError(validatePrice(priceAmount))}
              required
              className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
          <div className="w-24">
            <label className="text-xs font-medium text-slate-500 block mb-1">Asset</label>
            <input
              type="text"
              value={priceAssetCode}
              onChange={(e) => setPriceAssetCode(e.target.value)}
              className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
        </div>
        {priceError && <p className="text-xs text-red-500">{priceError}</p>}

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Image URL</label>
          <input
            type="text"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Inventory</label>
          <input
            type="number"
            value={inventory}
            onChange={(e) => setInventory(e.target.value)}
            onBlur={() => setInventoryError(validateInventory(inventory))}
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        {inventoryError && <p className="text-xs text-red-500">{inventoryError}</p>}

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Low Stock Threshold</label>
          <input
            type="number"
            value={lowStockThreshold}
            onChange={(e) => setLowStockThreshold(e.target.value)}
            onBlur={() => setLowStockThresholdError(validateLowStockThreshold(lowStockThreshold))}
            className="w-full p-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        {lowStockThresholdError && <p className="text-xs text-red-500">{lowStockThresholdError}</p>}

        {submitError && <p className="text-xs text-red-500">{submitError}</p>}

        <button
          type="submit"
          className="mt-1 w-full py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
        >
          Add Product
        </button>
      </form>
    </Card>
  );
};
