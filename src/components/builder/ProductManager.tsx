'use client';

import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ProductDTO } from '@/types/product';
import { SAMPLE_PREFIX, isSampleProduct } from '@/lib/templates';
import { UseProductsResult } from '@/hooks/useProducts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CATEGORY_MAX } from '@/lib/productCollections';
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
  // Optional so older callers keep an add-only manager.
  updateProduct?: UseProductsResult['updateProduct'];
  removeProduct: UseProductsResult['removeProduct'];
}

const fieldClass = 'bg-slate-50 text-slate-800';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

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

const validateCompareAt = (value: string, price: string): string | null => {
  if (value.trim() === '') return null;
  const compare = Number(value);
  if (!(Number.isFinite(compare) && compare > 0)) return 'Compare-at price must be a number greater than 0';
  const parsedPrice = Number(price);
  if (Number.isFinite(parsedPrice) && price.trim() !== '' && !(compare > parsedPrice)) return 'Compare-at price must be greater than the price';
  return null;
};

const sampleCount = (n: number) => `${n} sample ${n === 1 ? 'product' : 'products'}`;

export const ProductManager = ({ products, isLoading, addProduct, updateProduct, removeProduct }: Props) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const removingSamples = useRef(false);
  // Shown state for the same run, so the trigger is disabled while it lasts.
  const [removing, setRemoving] = useState(false);
  // Set when the dialog closes because the owner confirmed.
  const confirmedRemove = useRef(false);
  const samples = products.filter(isSampleProduct);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceAmount, setPriceAmount] = useState('');
  const [priceAssetCode, setPriceAssetCode] = useState('XLM');
  const [imageUrl, setImageUrl] = useState('');
  const [inventory, setInventory] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [category, setCategory] = useState('');
  const [compareAt, setCompareAt] = useState('');
  const [featured, setFeatured] = useState(false);
  const [compareAtError, setCompareAtError] = useState<string | null>(null);
  // The product being edited; null means the form adds a new product.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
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
    setCategory('');
    setCompareAt('');
    setFeatured(false);
    setCompareAtError(null);
    setEditingId(null);
    setPriceError(null);
    setInventoryError(null);
    setLowStockThresholdError(null);
    setSubmitError(null);
  };

  const editing = editingId === null ? undefined : products.find((p) => p.id === editingId);
  // The product can vanish while it is being edited (deleted, or another wallet's catalog loaded).
  useEffect(() => {
    if (editingId !== null && !products.some((p) => p.id === editingId)) resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, editingId]);

  const startEdit = (p: ProductDTO) => {
    resetForm();
    setEditingId(p.id);
    setName(p.name);
    setDescription(p.description ?? '');
    setPriceAmount(String(p.priceAmount));
    setPriceAssetCode(p.priceAssetCode);
    setImageUrl(p.imageUrl ?? '');
    setInventory(String(p.inventory));
    setLowStockThreshold(String(p.lowStockThreshold));
    setCategory(p.category ?? '');
    setCompareAt(p.compareAtPrice == null ? '' : String(p.compareAtPrice));
    setFeatured(p.featured === true);
  };

  const handleDelete = async (productId: string) => {
    setDeleteError(null);
    try {
      await removeProduct(productId);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete product');
    }
  };

  // Deletes only the products named as samples, one after another. A failure
  // does not stop the rest; the toast says how many went and how many stayed.
  const handleRemoveSamples = async () => {
    // The trigger is disabled during a run; this guards a confirm that still slips through.
    if (removingSamples.current) {
      toast('Sample products are already being removed.');
      return;
    }
    removingSamples.current = true;
    setRemoving(true);
    try {
      const targets = samples.map((p) => p.id);
      let failed = 0;
      for (const id of targets) {
        try {
          await removeProduct(id);
        } catch {
          failed += 1;
        }
      }
      const removed = targets.length - failed;
      toast(failed === 0 ? `Removed ${sampleCount(removed)}` : `Removed ${sampleCount(removed)}. ${sampleCount(failed)} could not be removed.`);
    } finally {
      removingSamples.current = false;
      setRemoving(false);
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

    const compareAtValidationError = validateCompareAt(compareAt, priceAmount);
    setCompareAtError(compareAtValidationError);
    if (compareAtValidationError) return;

    const parsedPrice = Number(priceAmount);
    const parsedInventory = inventory.trim() === '' ? 0 : Number(inventory);
    const parsedLowStockThreshold = lowStockThreshold.trim() === '' ? 5 : Number(lowStockThreshold);

    // A second submit while one is in flight would duplicate the write.
    if (submittingRef.current) return;
    const base = {
      name,
      description: description.trim() === '' ? null : description,
      priceAmount: parsedPrice,
      priceAssetCode: priceAssetCode.trim() === '' ? 'XLM' : priceAssetCode,
      imageUrl: imageUrl.trim() === '' ? null : imageUrl,
      inventory: parsedInventory,
      lowStockThreshold: parsedLowStockThreshold,
    };
    const trimmedCategory = category.trim();
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (editingId !== null && updateProduct) {
        // Edits send explicit nulls so a blank field clears the stored value.
        await updateProduct(editingId, { ...base, category: trimmedCategory === '' ? null : trimmedCategory, featured, compareAtPrice: compareAt.trim() === '' ? null : Number(compareAt) });
      } else {
        await addProduct({
          ...base,
          ...(trimmedCategory !== '' ? { category: trimmedCategory } : {}),
          ...(featured ? { featured } : {}),
          ...(compareAt.trim() !== '' ? { compareAtPrice: Number(compareAt) } : {}),
        });
      }
      resetForm();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : editingId !== null ? 'Failed to update product' : 'Failed to add product');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Card className="p-6 h-fit">
      {/* Takes focus after sample products are removed, since their button goes away. */}
      <h3 ref={headingRef} tabIndex={-1} className="font-bold text-slate-800 mb-4 focus:outline-none">
        Manage Products
      </h3>

      {samples.length > 0 && (
        <AlertDialog
          onOpenChange={(open) => {
            if (open) confirmedRemove.current = false;
          }}
        >
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" size="sm" disabled={removing} className="mb-4 w-full text-red-700 hover:text-red-800">
              Remove sample products
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent
            onCloseAutoFocus={(e) => {
              // Confirming removes the trigger, so focus goes to the stable heading.
              if (!confirmedRemove.current) return;
              e.preventDefault();
              headingRef.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {sampleCount(samples.length)}?</AlertDialogTitle>
              <AlertDialogDescription>
                Only products whose names start with &quot;{SAMPLE_PREFIX}&quot; are deleted. Your other products stay.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  confirmedRemove.current = true;
                  void handleRemoveSamples();
                }}
              >
                Remove {sampleCount(samples.length)}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {deleteError && <Alert variant="destructive" className="mb-2 text-xs">{deleteError}</Alert>}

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
                {(product.category || product.featured) && (
                  <p className="text-xs text-slate-500 truncate">{[product.category, product.featured ? 'Featured' : null].filter(Boolean).join(' · ')}</p>
                )}
                {product.inventory === 0 ? (
                  <span className="text-xs text-red-600 font-medium">Out of stock</span>
                ) : product.inventory <= product.lowStockThreshold ? (
                  <span className="text-xs text-amber-600 font-medium">Low stock</span>
                ) : null}
              </div>
              {updateProduct && (
                <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${product.name}`} aria-pressed={editingId === product.id} onClick={() => startEdit(product)} className="text-xs font-medium">
                  Edit
                </Button>
              )}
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
        <p className="text-xs text-slate-500">
          Product changes are live: edits to a price, category or stock appear on your published store without publishing. Publish only controls layout and collection settings.
        </p>
        {editing && <p className="text-sm font-medium text-slate-800" role="status">Editing {editing.name}</p>}
        <div>
          <Label htmlFor="product-name" className={labelClass}>Name</Label>
          <Input
            id="product-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className={fieldClass}
          />
        </div>

        <div>
          <Label htmlFor="product-description" className={labelClass}>Description</Label>
          <Input
            id="product-description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <Label htmlFor="product-price" className={labelClass}>Price Amount</Label>
            <Input
              id="product-price"
              type="number"
              value={priceAmount}
              onChange={(e) => setPriceAmount(e.target.value)}
              onBlur={() => setPriceError(validatePrice(priceAmount))}
              required
              className={fieldClass}
            />
          </div>
          <div className="w-24">
            <Label htmlFor="product-asset" className={labelClass}>Asset</Label>
            <Input
              id="product-asset"
              type="text"
              value={priceAssetCode}
              onChange={(e) => setPriceAssetCode(e.target.value)}
              className={fieldClass}
            />
          </div>
        </div>
        {priceError && <p className="text-xs text-red-500">{priceError}</p>}

        <div>
          <Label htmlFor="product-image-url" className={labelClass}>Image URL</Label>
          <Input
            id="product-image-url"
            type="text"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div>
          <Label htmlFor="product-inventory" className={labelClass}>Inventory</Label>
          <Input
            id="product-inventory"
            type="number"
            value={inventory}
            onChange={(e) => setInventory(e.target.value)}
            onBlur={() => setInventoryError(validateInventory(inventory))}
            className={fieldClass}
          />
        </div>
        {inventoryError && <p className="text-xs text-red-500">{inventoryError}</p>}

        <div>
          <Label htmlFor="product-low-stock" className={labelClass}>Low Stock Threshold</Label>
          <Input
            id="product-low-stock"
            type="number"
            value={lowStockThreshold}
            onChange={(e) => setLowStockThreshold(e.target.value)}
            onBlur={() => setLowStockThresholdError(validateLowStockThreshold(lowStockThreshold))}
            className={fieldClass}
          />
        </div>
        {lowStockThresholdError && <p className="text-xs text-red-500">{lowStockThresholdError}</p>}

        <div>
          <Label htmlFor="product-category" className={labelClass}>Category</Label>
          <Input
            id="product-category"
            type="text"
            maxLength={CATEGORY_MAX}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div>
          <Label htmlFor="product-compare-at" className={labelClass}>Compare-at price</Label>
          <Input
            id="product-compare-at"
            type="number"
            value={compareAt}
            aria-invalid={compareAtError ? true : undefined}
            aria-describedby={compareAtError ? 'product-compare-at-error' : undefined}
            onChange={(e) => {
              setCompareAt(e.target.value);
              // Clear a shown error while typing; clearing it on blur would shift the layout mid-click.
              if (compareAtError) setCompareAtError(validateCompareAt(e.target.value, priceAmount));
            }}
            onBlur={() => setCompareAtError(validateCompareAt(compareAt, priceAmount))}
            className={fieldClass}
          />
        </div>
        {compareAtError && <p id="product-compare-at-error" className="text-xs text-red-500">{compareAtError}</p>}

        <div className="flex items-center gap-2">
          <Switch id="product-featured" checked={featured} onCheckedChange={setFeatured} aria-label="Featured product" />
          <Label htmlFor="product-featured" className="text-sm text-slate-700">Featured product</Label>
        </div>

        {submitError && <p className="text-xs text-red-500" role="alert">{submitError}</p>}

        <Button type="submit" disabled={submitting} className="mt-1 w-full">
          {submitting ? 'Saving...' : editing ? 'Save changes' : 'Add Product'}
        </Button>
        {editing && (
          <Button type="button" variant="outline" disabled={submitting} onClick={resetForm} className="w-full">
            Cancel editing
          </Button>
        )}
      </form>
    </Card>
  );
};
