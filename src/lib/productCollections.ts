import type { ProductDTO } from '@/types/product';

export type GridSource = 'all' | 'featured' | 'category';
export type GridSort = 'default' | 'price-asc' | 'price-desc' | 'name' | 'newest';
export interface GridCollection { source?: GridSource; category?: string; sort?: GridSort; limit?: number }

export const GRID_SOURCES: readonly GridSource[] = ['all', 'featured', 'category'];
export const GRID_SORTS: readonly GridSort[] = ['default', 'price-asc', 'price-desc', 'name', 'newest'];
export const GRID_LIMIT_MIN = 1;
export const GRID_LIMIT_MAX = 48;
export const CATEGORY_MAX = 80;

export const categoryKey = (category: string): string => category.trim().toLowerCase();

// Absent or malformed values are dropped so legacy snapshots keep their original behaviour.
export function normalizeCollection(raw: unknown): GridCollection {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: GridCollection = {};
  if (GRID_SOURCES.includes(r.source as GridSource)) out.source = r.source as GridSource;
  if (typeof r.category === 'string') {
    const category = r.category.trim();
    if (category && category.length <= CATEGORY_MAX) out.category = category;
  }
  if (GRID_SORTS.includes(r.sort as GridSort)) out.sort = r.sort as GridSort;
  if (typeof r.limit === 'number' && Number.isInteger(r.limit) && r.limit >= GRID_LIMIT_MIN && r.limit <= GRID_LIMIT_MAX) out.limit = r.limit;
  return out;
}

// One option per case-insensitive category. The label is the smallest spelling
// so it never depends on the order products were fetched in.
export function categoryOptions(products: ProductDTO[]): { key: string; label: string }[] {
  const labels = new Map<string, string>();
  for (const { category } of products) {
    const label = category?.trim();
    if (!label) continue;
    const key = categoryKey(label);
    const current = labels.get(key);
    if (current === undefined || label < current) labels.set(key, label);
  }
  return Array.from(labels, ([key, label]) => ({ key, label })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// A compare-at amount is only shown as a sale when it is a finite number above the price.
export function validSalePrice(product: ProductDTO): number | null {
  const c = product.compareAtPrice;
  return typeof c === 'number' && Number.isFinite(c) && c > product.priceAmount ? c : null;
}

const byId = (a: ProductDTO, b: ProductDTO) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const time = (p: ProductDTO) => {
  const t = p.createdAt ? Date.parse(p.createdAt) : NaN;
  return Number.isNaN(t) ? -Infinity : t;
};

const COMPARATORS: Record<Exclude<GridSort, 'default'>, (a: ProductDTO, b: ProductDTO) => number> = {
  'price-asc': (a, b) => a.priceAmount - b.priceAmount || byId(a, b),
  'price-desc': (a, b) => b.priceAmount - a.priceAmount || byId(a, b),
  name: (a, b) => {
    const x = a.name.toLowerCase(), y = b.name.toLowerCase();
    return (x < y ? -1 : x > y ? 1 : 0) || byId(a, b);
  },
  newest: (a, b) => {
    const x = time(a), y = time(b);
    return (x === y ? 0 : x > y ? -1 : 1) || byId(a, b);
  },
};

// Source filter, then name search, then sort, then limit. Never mutates the input.
export function selectProducts(products: ProductDTO[], options: GridCollection & { query?: string }): ProductDTO[] {
  const { source = 'all', category, sort = 'default', limit, query = '' } = options;
  let result = products.filter((p) => {
    if (source === 'featured') return p.featured === true;
    if (source === 'category') return category !== undefined && !!p.category && categoryKey(p.category) === categoryKey(category);
    return true;
  });
  const q = query.trim().toLowerCase();
  if (q) result = result.filter((p) => p.name.toLowerCase().includes(q));
  if (sort !== 'default') result = [...result].sort(COMPARATORS[sort]);
  return limit === undefined ? result : result.slice(0, limit);
}
