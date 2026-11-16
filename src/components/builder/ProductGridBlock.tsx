'use client';

import React, { useState } from 'react';
import { BlockLayout, GridColumns } from '@/types/store';
import { isGridColumns } from '@/lib/storeContent';
import { backgroundOf, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { ProductDTO } from '@/types/product';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { selectProducts, normalizeCollection } from '@/lib/productCollections';
import { ProductCard } from '@/components/builder/ProductCard';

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
  // Raw block props; normalized here so legacy or malformed values fall back safely.
  collection?: unknown;
  layout?: BlockLayout;
}

export const ProductGridBlock = ({ products, isLoading, heading, showSearch, columns, collection, layout }: Props) => {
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
  const settings = normalizeCollection(collection);
  const hasCollection = settings.source !== undefined && settings.source !== 'all';
  const filtered = selectProducts(products, { ...settings, query: activeQuery });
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
          <p className="text-sm text-slate-500">{activeQuery || !hasCollection ? 'No products match your search.' : 'No products in this collection.'}</p>
          {activeQuery && <Button
            type="button"
            variant="link"
            onClick={() => setQuery('')}
            className={`inline-block h-auto p-0 mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 hover:no-underline rounded-none ${FOCUS_RING}`}
          >
            Clear search
          </Button>}
        </div>
      ) : (
        <div className={gridClass}>
          {filtered.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
};
