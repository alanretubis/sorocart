'use client';

import React, { useState } from 'react';
import { BlockLayout, GridColumns } from '@/types/store';
import { isGridColumns } from '@/lib/storeContent';
import { backgroundOf, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { ProductDTO } from '@/types/product';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

// The storefront is themed by its owner, not by the shadcn tokens, so every
// control below overrides the primitive's token colours, size and radius with
// the storefront's long-standing look. Only the keyboard focus ring is new; it
// is a blue ring with a white offset so it shows on light and dark backgrounds.
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white';

// Every class is a literal so Tailwind's scanner emits it. Columns follow the
// viewport, not the block's own width. 3 is the same as the original grid.
const GRID_CLASSES: Record<GridColumns | 'default', string> = {
  default: 'grid-cols-2 md:grid-cols-3',
  2: 'grid-cols-2',
  3: 'grid-cols-2 md:grid-cols-3',
  4: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4',
  5: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-5',
};

// Products are owned by a single useProducts() call in src/app/page.tsx and
// passed down, so this grid stays in sync with ProductManager edits.
interface Props {
  products: ProductDTO[];
  isLoading: boolean;
  heading: string;
  showSearch: boolean;
  columns?: GridColumns;
  layout?: BlockLayout;
}

export const ProductGridBlock = ({ products, isLoading, heading, showSearch, columns, layout }: Props) => {
  // A stored value that bypassed validation renders as the default grid.
  const validColumns = isGridColumns(columns) ? columns : undefined;
  const gridClass = `grid ${GRID_CLASSES[validColumns ?? 'default']} gap-4 my-4`;
  const background = layout ? backgroundOf(layout) : null;
  // The grid has no padding or radius of its own; an owner's choice adds one.
  const boxClass = layout ? `${paddingClass(layout, '')} ${cornersClass(layout, '')}`.trim() : '';
  const boxStyle = background ? { backgroundColor: background, color: readableTextOn(background) } : undefined;
  const [query, setQuery] = useState('');
  // With the search box hidden, a query typed earlier must not keep filtering.
  const activeQuery = showSearch ? query.trim().toLowerCase() : '';
  const filtered = products.filter((p) => p.name.toLowerCase().includes(activeQuery));
  const title = heading && <h2 className="text-xl font-bold mt-4 break-words md:text-2xl">{heading}</h2>;

  if (isLoading) {
    return (
      <div className={boxClass || undefined} style={boxStyle}>
        {title}
        <div className={gridClass} role="status">
          <span className="sr-only">Loading products...</span>
          {Array.from({ length: validColumns ?? 3 }, (_, i) => i).map((i) => (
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
          className={`inline-block h-auto w-full mb-4 p-2 text-sm md:text-sm text-slate-800 bg-slate-50 border-slate-200 rounded-md shadow-none placeholder:text-gray-400 ${FOCUS_RING}`}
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
        <div className={gridClass}>
          {filtered.map((product) => {
            const [whole, fraction = '00'] = product.priceAmount
              .toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7, useGrouping: false })
              .split('.');
            return (
              <div key={product.id} className="flex flex-col p-4 bg-white rounded-md border border-slate-200 hover:shadow-md transition-shadow">
                {product.imageUrl ? (
                  <img src={product.imageUrl} alt={product.name} className="w-full h-44 object-contain mb-3" />
                ) : (
                  <div className="w-full h-44 bg-slate-100 mb-3 flex items-center justify-center">
                    <span className="text-xs text-slate-400">No image</span>
                  </div>
                )}
                <p className="text-sm font-medium text-[#007185] line-clamp-2 break-words" title={product.name}>
                  {product.name}
                </p>
                {product.description && <p className="text-xs text-slate-500 mt-1 line-clamp-2 break-words">{product.description}</p>}
                <p className="mt-2 flex items-baseline gap-1 text-[#0f1111]">
                  <span className="text-2xl font-medium">{whole}</span>
                  <span className="text-sm font-medium">.{fraction}</span>
                  <span className="text-xs text-slate-500">{product.priceAssetCode}</span>
                </p>
                {product.inventory === 0 ? (
                  <span className="mt-1 text-sm text-[#b12704]">Currently unavailable</span>
                ) : product.inventory <= product.lowStockThreshold ? (
                  <span className="mt-1 text-sm text-[#b12704]">Only {product.inventory} left in stock</span>
                ) : (
                  <span className="mt-1 text-sm text-[#007600]">In stock</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
