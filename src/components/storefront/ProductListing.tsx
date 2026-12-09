import React from 'react';
import { ProductDTO } from '@/types/product';
import { ProductCard } from '@/components/builder/ProductCard';
import { LISTING_SLUG } from '@/lib/storeContent';
import { LISTING_SORTS, ListingSort, filterAndSortProducts } from '@/lib/productListing';

interface Props {
  products: ProductDTO[];
  isLoading: boolean;
  query: string;
  sort: ListingSort;
  basePath: string;
}

const SORT_LABELS: Record<ListingSort, string> = {
  default: 'Default',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
  name: 'Name: A to Z',
};

// Same literal classes as the product grid block at four columns.
const GRID = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 my-4';

// The query is only ever a React text child, never HTML.
export function ProductListing({ products, isLoading, query, sort, basePath }: Props) {
  const action = `${basePath}/${LISTING_SLUG}`;
  if (isLoading) {
    return (
      <div role="status" className={GRID}>
        <span className="sr-only">Loading products...</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="p-4 bg-white rounded-lg border border-slate-200 animate-pulse">
            <div className="w-full h-32 bg-slate-200 rounded mb-2" />
            <div className="h-4 bg-slate-200 rounded w-3/4 mb-1" />
            <div className="h-3 bg-slate-200 rounded w-1/2" />
          </div>
        ))}
      </div>
    );
  }

  const results = filterAndSortProducts(products, query, sort);
  const n = results.length;
  const count = query ? `${n} ${n === 1 ? 'result' : 'results'} for “${query}”` : `${n} ${n === 1 ? 'product' : 'products'}`;

  return (
    <section>
      <h1 className="text-2xl font-bold break-words">{query ? 'Search results' : 'All products'}</h1>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm opacity-80 break-words min-w-0">{count}</p>
        <form action={action} method="get" className="flex items-center gap-2">
          <input type="hidden" name="q" value={query} />
          <label htmlFor="listing-sort" className="text-sm">Sort by</label>
          <select
            id="listing-sort"
            name="sort"
            defaultValue={sort}
            className="rounded-md border border-slate-300 bg-white p-1.5 text-sm text-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {LISTING_SORTS.map((value) => (
              <option key={value} value={value}>{SORT_LABELS[value]}</option>
            ))}
          </select>
          <button type="submit" className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
            Apply
          </button>
        </form>
      </div>
      {n === 0 ? (
        <div className="my-4 rounded-lg border border-slate-200 bg-slate-100 p-10 text-center">
          <p className="text-sm text-slate-600 break-words">
            {query ? `No products match “${query}”.` : 'No products available yet.'}
          </p>
          {query && (
            <a href={action} className="mt-2 inline-block text-sm font-medium text-blue-600 underline">
              View all products
            </a>
          )}
        </div>
      ) : (
        <div className={GRID}>
          {results.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </section>
  );
}
