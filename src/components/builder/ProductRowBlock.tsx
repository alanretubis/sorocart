'use client';

import React from 'react';
import Link from 'next/link';
import { BlockLayout, ProductRowProps, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { BlockShell, EmptyHint } from './BlockShell';
import { ProductCard } from './ProductCard';
import { ScrollRow } from './ScrollRow';

interface ProductRowBlockProps extends ProductRowProps {
  layout: BlockLayout;
  theme: StoreTheme;
  products: ProductDTO[];
  isLoading: boolean;
  basePath: string;
  interactive: boolean;
}

const CARD_CLASS = 'w-56 shrink-0 snap-start';

// The products to show: the store's own order for "all"; the owner's pick order for "picked",
// where an id with no product (deleted since) is skipped without a trace.
export function rowProducts(source: ProductRowProps['source'], productIds: string[], limit: number, products: ProductDTO[]): ProductDTO[] {
  if (source === 'picked') {
    const byId = new Map(products.map((p) => [p.id, p]));
    return productIds.flatMap((id) => {
      const found = byId.get(id);
      return found ? [found] : [];
    }).slice(0, limit);
  }
  return products.slice(0, limit);
}

export const ProductRowBlock = ({ heading, source, productIds, limit, showSeeAll, seeAllLabel, layout, theme, products, isLoading, basePath, interactive }: ProductRowBlockProps) => {
  const title = heading.trim();
  const seeAll = seeAllLabel.trim();
  const shown = isLoading ? [] : rowProducts(source, productIds, limit, products);
  if (!isLoading && shown.length === 0) {
    return interactive ? null : <EmptyHint layout={layout} theme={theme}>Product row: add products to show</EmptyHint>;
  }
  const seeAllClass = 'shrink-0 text-sm font-semibold underline underline-offset-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
  return (
    <BlockShell layout={layout} theme={theme}>
      {(title || (showSeeAll && seeAll)) && (
        <div className="mb-4 flex items-baseline justify-between gap-4">
          {title ? <h2 className="min-w-0 text-xl font-bold break-words">{title}</h2> : <span />}
          {showSeeAll && seeAll && (interactive ? (
            <Link href={`${basePath}/products`} className={seeAllClass}>{seeAll}</Link>
          ) : (
            <span className={seeAllClass}>{seeAll}</span>
          ))}
        </div>
      )}
      {isLoading ? (
        <div role="status" className="flex gap-4 overflow-hidden">
          <span className="sr-only">Loading products...</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${CARD_CLASS} p-4 bg-white rounded-md border border-slate-200 animate-pulse`}>
              <div className="w-full h-44 bg-slate-200 rounded mb-3" />
              <div className="h-4 bg-slate-200 rounded w-3/4 mb-1" />
              <div className="h-3 bg-slate-200 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <ScrollRow label={title || 'Products'}>
          {shown.map((product) => (
            <div key={product.id} data-row-card="" className={`${CARD_CLASS} text-slate-800`}>
              <ProductCard product={product} />
            </div>
          ))}
        </ScrollRow>
      )}
    </BlockShell>
  );
};
