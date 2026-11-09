import { MAX_QUERY } from '@/lib/storeContent';
import { ProductDTO } from '@/types/product';

export type ListingSort = 'default' | 'price-asc' | 'price-desc' | 'name';
export const LISTING_SORTS: readonly ListingSort[] = ['default', 'price-asc', 'price-desc', 'name'];

type Raw = string | string[] | undefined;
const first = (v: Raw): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');

export function parseListingParams(raw: { q?: string | string[]; sort?: string | string[] }): { q: string; sort: ListingSort } {
  const sort = first(raw.sort);
  return {
    q: first(raw.q).trim().slice(0, MAX_QUERY),
    sort: LISTING_SORTS.find((s) => s === sort) ?? 'default',
  };
}

export function filterAndSortProducts(products: ProductDTO[], q: string, sort: ListingSort): ProductDTO[] {
  const needle = q.trim().toLowerCase();
  const matches = needle
    ? products.filter((p) => p.name.toLowerCase().includes(needle) || (p.description ?? '').toLowerCase().includes(needle))
    : [...products];
  // Array.prototype.sort is stable, so equal keys keep their original order.
  if (sort === 'price-asc') return matches.sort((a, b) => a.priceAmount - b.priceAmount);
  if (sort === 'price-desc') return matches.sort((a, b) => b.priceAmount - a.priceAmount);
  if (sort === 'name') return matches.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return matches;
}
