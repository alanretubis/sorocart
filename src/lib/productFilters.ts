import type { ProductDTO } from '@/types/product';
import { categoryKey, validSalePrice } from '@/lib/productCollections';

export type StockFilter = 'all' | 'in' | 'low' | 'out';
export type StockStatus = 'in' | 'low' | 'out';

// Filter value for products that have no category.
export const UNCATEGORIZED = '__uncategorized__';

export interface ProductFilters {
  query: string;
  // A category key (see categoryKey), UNCATEGORIZED, or '' for every category.
  category: string;
  stock: StockFilter;
  featuredOnly: boolean;
  onSaleOnly: boolean;
}

export const NO_FILTERS: ProductFilters = { query: '', category: '', stock: 'all', featuredOnly: false, onSaleOnly: false };

// The same thresholds the product list shows as "Out of stock" and "Low stock".
export function stockStatus(product: ProductDTO): StockStatus {
  if (product.inventory === 0) return 'out';
  return product.inventory <= product.lowStockThreshold ? 'low' : 'in';
}

export const hasActiveFilters = (f: ProductFilters): boolean =>
  f.query.trim() !== '' || f.category !== '' || f.stock !== 'all' || f.featuredOnly || f.onSaleOnly;

// Every active filter must match. Search looks at name, description and category, ignoring case. Never mutates the input.
export function filterProducts(products: ProductDTO[], filters: ProductFilters): ProductDTO[] {
  const q = filters.query.trim().toLowerCase();
  return products.filter((p) => {
    const category = p.category?.trim() ?? '';
    if (q) {
      const haystack = `${p.name}\n${p.description ?? ''}\n${category}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (filters.category === UNCATEGORIZED) {
      if (category !== '') return false;
    } else if (filters.category !== '' && (category === '' || categoryKey(category) !== filters.category)) {
      return false;
    }
    if (filters.stock !== 'all' && stockStatus(p) !== filters.stock) return false;
    if (filters.featuredOnly && p.featured !== true) return false;
    if (filters.onSaleOnly && validSalePrice(p) === null) return false;
    return true;
  });
}
