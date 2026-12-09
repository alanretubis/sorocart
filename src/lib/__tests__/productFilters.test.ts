import { NO_FILTERS, UNCATEGORIZED, filterProducts, hasActiveFilters, stockStatus } from '@/lib/productFilters';
import { ProductDTO } from '@/types/product';

const p = (id: string, o: Partial<ProductDTO> = {}): ProductDTO => ({
  id, name: id, description: null, priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 20, lowStockThreshold: 5, ...o,
});
const ids = (list: ProductDTO[]) => list.map((x) => x.id);

describe('stockStatus', () => {
  test('matches the list wording: zero is out, at or below the threshold is low', () => {
    expect(stockStatus(p('a', { inventory: 0 }))).toBe('out');
    expect(stockStatus(p('a', { inventory: 5, lowStockThreshold: 5 }))).toBe('low');
    expect(stockStatus(p('a', { inventory: 6, lowStockThreshold: 5 }))).toBe('in');
    expect(stockStatus(p('a', { inventory: 0, lowStockThreshold: 0 }))).toBe('out');
  });
});

describe('filterProducts', () => {
  const list = [
    p('mug', { name: 'Blue Mug', description: 'Holds hot tea', category: 'Kitchen', featured: true, compareAtPrice: 14 }),
    p('pan', { name: 'Frying pan', category: ' kitchen ', inventory: 3 }),
    p('hat', { name: 'Sun Hat', description: 'Shade for the beach', category: 'Clothing', inventory: 0 }),
    p('pen', { name: 'Pen', category: null }),
    p('odd', { name: 'Odd', category: '   ', compareAtPrice: 10 }),
  ];

  test('no filters returns every product in order, as a new array', () => {
    const out = filterProducts(list, NO_FILTERS);
    expect(ids(out)).toEqual(['mug', 'pan', 'hat', 'pen', 'odd']);
    expect(out).not.toBe(list);
  });
  test('search matches name, description and category, ignoring case and surrounding spaces', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, query: '  MUG ' }))).toEqual(['mug']);
    expect(ids(filterProducts(list, { ...NO_FILTERS, query: 'tea' }))).toEqual(['mug']);
    expect(ids(filterProducts(list, { ...NO_FILTERS, query: 'clothing' }))).toEqual(['hat']);
    expect(filterProducts(list, { ...NO_FILTERS, query: 'zzz' })).toEqual([]);
  });
  test('category filter is case-insensitive and ignores padding', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, category: 'kitchen' }))).toEqual(['mug', 'pan']);
  });
  test('uncategorized covers null, empty and blank categories', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, category: UNCATEGORIZED }))).toEqual(['pen', 'odd']);
  });
  test('stock filter', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, stock: 'out' }))).toEqual(['hat']);
    expect(ids(filterProducts(list, { ...NO_FILTERS, stock: 'low' }))).toEqual(['pan']);
    expect(ids(filterProducts(list, { ...NO_FILTERS, stock: 'in' }))).toEqual(['mug', 'pen', 'odd']);
  });
  test('featured and on-sale filters; an invalid compare-at is not a sale', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, featuredOnly: true }))).toEqual(['mug']);
    expect(ids(filterProducts(list, { ...NO_FILTERS, onSaleOnly: true }))).toEqual(['mug']);
  });
  test('filters combine with AND', () => {
    expect(ids(filterProducts(list, { ...NO_FILTERS, category: 'kitchen', stock: 'low' }))).toEqual(['pan']);
    expect(filterProducts(list, { ...NO_FILTERS, query: 'mug', stock: 'out' })).toEqual([]);
  });
  test('legacy products without the new fields never throw', () => {
    expect(ids(filterProducts([p('old')], { ...NO_FILTERS, onSaleOnly: true, featuredOnly: true }))).toEqual([]);
    expect(ids(filterProducts([p('old')], NO_FILTERS))).toEqual(['old']);
  });
});

describe('hasActiveFilters', () => {
  test('is false for defaults and blank search, true for any single filter', () => {
    expect(hasActiveFilters(NO_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...NO_FILTERS, query: '   ' })).toBe(false);
    for (const f of [{ query: 'a' }, { category: 'x' }, { stock: 'low' as const }, { featuredOnly: true }, { onSaleOnly: true }]) {
      expect(hasActiveFilters({ ...NO_FILTERS, ...f })).toBe(true);
    }
  });
});
