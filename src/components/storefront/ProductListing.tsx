import React from 'react';
import { ProductDTO } from '@/types/product';
import { ProductCard } from '@/components/builder/ProductCard';
import { LISTING_SLUG } from '@/lib/storeContent';
import { LISTING_SORTS, ListingFilters, ListingSort, filterAndSortProducts } from '@/lib/productListing';
import { categoryOptions } from '@/lib/productCollections';

interface Props {
  products: ProductDTO[];
  isLoading: boolean;
  query: string;
  sort: ListingSort;
  basePath: string;
  filters?: ListingFilters;
  offline?: boolean;
}

const SORT_LABELS: Record<ListingSort, string> = {
  default: 'Default',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
  name: 'Name: A to Z',
  newest: 'Newest first',
};

// Same literal classes as the product grid block at four columns.
const GRID = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 my-4';

// The query is only ever a React text child, never HTML.
export function ProductListing({ products, isLoading, query, sort, basePath, filters = {}, offline = false }: Props) {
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

  const results = filterAndSortProducts(products, query, sort, filters);
  const categories = categoryOptions(products);
  const filtered = !!(filters.category || filters.inStock || filters.onSale);
  const n = results.length;
  const count = query ? `${n} ${n === 1 ? 'result' : 'results'} for “${query}”` : `${n} ${n === 1 ? 'product' : 'products'}`;

  return (
    <section>
      <h1 className="text-2xl font-bold break-words">{query ? 'Search results' : 'All products'}</h1>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm opacity-80 break-words min-w-0">{count}</p>
        {!offline && <form action={action} method="get" className="flex flex-wrap items-center gap-2">
          {categories.length > 0 && (
            <>
              <label htmlFor="listing-category" className="text-sm">Category</label>
              <select id="listing-category" name="category" defaultValue={filters.category ?? ''}
                className="min-w-0 max-w-full rounded-md border border-slate-300 bg-white p-1.5 text-sm text-slate-800 focus-visible:ring-2 focus-visible:ring-blue-500">
                <option value="">All categories</option>
                {categories.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </>
          )}
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" name="inStock" value="1" defaultChecked={filters.inStock} /> In stock only
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" name="onSale" value="1" defaultChecked={filters.onSale} /> On sale only
          </label>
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
        </form>}
      </div>
      {n === 0 ? (
        <div className="my-4 rounded-lg border border-slate-200 bg-slate-100 p-10 text-center">
          <p className="text-sm text-slate-600 break-words">
            {query ? `No products match “${query}”.` : filtered ? 'No products match these filters.' : 'No products available yet.'}
          </p>
          {(query || filtered) && (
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
