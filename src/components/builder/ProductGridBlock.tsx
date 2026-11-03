'use client';

import React from 'react';
import { ProductDTO } from '@/types/product';

// Products are owned by a single useProducts() call in src/app/page.tsx and
// passed down, so this grid stays in sync with ProductManager edits.
interface Props {
  products: ProductDTO[];
  isLoading: boolean;
}

export const ProductGridBlock = ({ products, isLoading }: Props) => {

  if (isLoading) {
    return (
      <div className="p-10 bg-slate-100 text-center rounded-lg my-4 border border-slate-200">
        <p className="text-sm text-slate-500">Loading products...</p>
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="p-10 bg-slate-100 text-center rounded-lg my-4 border border-slate-200">
        <p className="text-sm text-slate-500">No products yet — add some in the Product Manager.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 my-4">
      {products.map((product) => (
        <div key={product.id} className="p-4 bg-white rounded-lg border border-slate-200 shadow-sm">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              className="w-full h-32 object-cover rounded mb-2"
            />
          ) : (
            <div className="w-full h-32 bg-slate-200 rounded mb-2 flex items-center justify-center">
              <span className="text-xs text-slate-400">No image</span>
            </div>
          )}
          <p className="font-semibold text-slate-800 truncate">{product.name}</p>
          <p className="text-sm text-slate-600">
            {product.priceAmount} {product.priceAssetCode}
          </p>
          <p className="text-xs text-slate-400">Inventory: {product.inventory}</p>
        </div>
      ))}
    </div>
  );
};
