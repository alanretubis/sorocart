'use client';

import React, { useState } from 'react';
import { BlockLayout } from '@/types/store';
import { backgroundOf, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { ProductDTO } from '@/types/product';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

// The storefront is themed by its owner, not by the shadcn tokens, so every
// control below overrides the primitive's token colours, size and radius with
// the storefront's long-standing look. Only the keyboard focus ring is new; it
// is a blue ring with a white offset so it shows on light and dark backgrounds.
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white';

// Products are owned by a single useProducts() call in src/app/page.tsx and
// passed down, so this grid stays in sync with ProductManager edits.
interface Props {
  products: ProductDTO[];
  isLoading: boolean;
  heading: string;
  showSearch: boolean;
  layout?: BlockLayout;
}

export const ProductGridBlock = ({ products, isLoading, heading, showSearch, layout }: Props) => {
  const background = layout ? backgroundOf(layout) : null;
  // The grid has no padding or radius of its own; an owner's choice adds one.
  const boxClass = layout ? `${paddingClass(layout, '')} ${cornersClass(layout, '')}`.trim() : '';
  const boxStyle = background ? { backgroundColor: background, color: readableTextOn(background) } : undefined;
  const [query, setQuery] = useState('');
  // With the search box hidden, a query typed earlier must not keep filtering.
  const activeQuery = showSearch ? query.trim().toLowerCase() : '';
  const filtered = products.filter((p) => p.name.toLowerCase().includes(activeQuery));
  const title = heading && <h2 className="text-2xl font-bold mt-4 break-words">{heading}</h2>;

  if (isLoading) {
    return (
      <div className={boxClass || undefined} style={boxStyle}>
        {title}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 my-4" role="status">
          <span className="sr-only">Loading products...</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-4 bg-white rounded-lg border border-slate-200 animate-pulse">
              <div className="w-full h-32 bg-slate-200 rounded mb-2" />
              <div className="h-4 bg-slate-200 rounded w-3/4 mb-1" />
              <div className="h-3 bg-slate-200 rounded w-1/2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className={boxClass || undefined} style={boxStyle}>
        {title}
        <div className="p-10 bg-slate-100 text-center rounded-lg my-4 border border-slate-200">
          <p className="text-sm text-slate-500">No products available yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={boxClass || undefined} style={boxStyle}>
      {title}
      {showSearch && (
        <Input
          type="text"
          aria-label="Search products"
          placeholder="Search products..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`inline-block h-auto w-full mb-4 p-2 text-sm md:text-sm text-slate-800 bg-slate-50 border-slate-200 rounded-lg shadow-none placeholder:text-gray-400 ${FOCUS_RING}`}
        />
      )}
      {filtered.length === 0 ? (
        <div className="p-10 bg-slate-100 text-center rounded-lg my-4 border border-slate-200">
          <p className="text-sm text-slate-500">No products match your search.</p>
          <Button
            type="button"
            variant="link"
            onClick={() => setQuery('')}
            className={`inline-block h-auto p-0 mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 hover:no-underline rounded-none ${FOCUS_RING}`}
          >
            Clear search
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 my-4">
          {filtered.map((product) => (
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
              {product.description && (
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 break-words">{product.description}</p>
              )}
              <p className="text-sm text-slate-600">
                {product.priceAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7 })} {product.priceAssetCode}
              </p>
              <p className="text-xs text-slate-400">Inventory: {product.inventory}</p>
              {product.inventory === 0 ? (
                <span className="text-xs text-red-600 font-medium">Out of stock</span>
              ) : product.inventory <= product.lowStockThreshold ? (
                <span className="text-xs text-amber-600 font-medium">Low stock</span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
