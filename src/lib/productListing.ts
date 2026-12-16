import { LISTING_SLUG, MAX_QUERY } from '@/lib/storeContent';
import { CATEGORY_MAX, categoryKey, selectProducts, validSalePrice } from '@/lib/productCollections';
import type { ProductDTO } from '@/types/product';

export type ListingSort = 'default' | 'price-asc' | 'price-desc' | 'name' | 'newest';
export const LISTING_SORTS: readonly ListingSort[] = ['default', 'price-asc', 'price-desc', 'name', 'newest'];

export interface ListingFilters {
  category?: string;
  inStock?: boolean;
  onSale?: boolean;
}

export type ListingParams = ListingFilters & { q: string; sort: ListingSort };
export type ListingSearch = Partial<Record<'q' | 'sort' | 'category' | 'inStock' | 'onSale', string | string[]>>;
const first = (v: string | string[] | undefined): string => Array.isArray(v) ? v[0] ?? '' : v ?? '';

export function parseListingParams(raw: ListingSearch): ListingParams {
  const sort = first(raw.sort);
  const category = categoryKey(first(raw.category)).slice(0, CATEGORY_MAX);
  return {
    q: first(raw.q).trim().slice(0, MAX_QUERY),
    sort: LISTING_SORTS.find((s) => s === sort) ?? 'default',
    ...(category ? { category } : {}),
    ...(first(raw.inStock) === '1' ? { inStock: true } : {}),
    ...(first(raw.onSale) === '1' ? { onSale: true } : {}),
  };
}

export function listingHref(basePath: string, params: Partial<ListingParams> = {}): string {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.sort && params.sort !== 'default') query.set('sort', params.sort);
  if (params.category) query.set('category', params.category);
  if (params.inStock) query.set('inStock', '1');
  if (params.onSale) query.set('onSale', '1');
  const search = query.toString();
  return `${basePath}/${LISTING_SLUG}${search ? `?${search}` : ''}`;
}

export function filterAndSortProducts(products: ProductDTO[], q: string, sort: ListingSort, filters: ListingFilters = {}): ProductDTO[] {
  const needle = q.trim().toLowerCase();
  const matches = products.filter((p) =>
    (!needle || p.name.toLowerCase().includes(needle) || (p.description ?? '').toLowerCase().includes(needle)) &&
    (!filters.category || categoryKey(p.category ?? '') === filters.category) &&
    (!filters.inStock || p.inventory > 0) &&
    (!filters.onSale || validSalePrice(p) !== null),
  );
  // Array.prototype.sort is stable, so equal keys keep their original order.
  if (sort === 'price-asc') return matches.sort((a, b) => a.priceAmount - b.priceAmount);
  if (sort === 'price-desc') return matches.sort((a, b) => b.priceAmount - a.priceAmount);
  if (sort === 'name') return matches.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  if (sort === 'newest') return selectProducts(matches, { sort });
  return matches;
}
