import { selectProducts, categoryOptions, categoryKey, normalizeCollection, validSalePrice } from '@/lib/productCollections';
import { ProductDTO } from '@/types/product';

const p = (id: string, o: Partial<ProductDTO> = {}): ProductDTO => ({
  id, name: id, description: null, priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 2, ...o,
});
const ids = (list: ProductDTO[]) => list.map((x) => x.id);

describe('selectProducts', () => {
  const list = [p('c', { priceAmount: 3, featured: true, category: 'Mugs' }), p('a', { priceAmount: 9, category: 'mugs' }), p('b', { priceAmount: 3, featured: true, category: 'Hats' })];
  test('no settings keeps the legacy order and applies no cap', () => {
    expect(ids(selectProducts(list, {}))).toEqual(['c', 'a', 'b']);
  });
  test('does not mutate the source array', () => {
    const copy = [...list];
    selectProducts(list, { sort: 'name', limit: 1 });
    expect(list).toEqual(copy);
  });
  test('featured source and case-insensitive category source', () => {
    expect(ids(selectProducts(list, { source: 'featured' }))).toEqual(['c', 'b']);
    expect(ids(selectProducts(list, { source: 'category', category: ' MUGS ' }))).toEqual(['c', 'a']);
  });
  test('a missing category yields an empty collection, not all products', () => {
    expect(selectProducts(list, { source: 'category', category: 'Gone' })).toEqual([]);
    expect(selectProducts(list, { source: 'category' })).toEqual([]);
  });
  test('name search applies after the source filter', () => {
    expect(ids(selectProducts(list, { source: 'featured', query: 'B' }))).toEqual(['b']);
  });
  test('sorts break ties by id', () => {
    expect(ids(selectProducts(list, { sort: 'price-asc' }))).toEqual(['b', 'c', 'a']);
    expect(ids(selectProducts(list, { sort: 'price-desc' }))).toEqual(['a', 'b', 'c']);
    expect(ids(selectProducts(list, { sort: 'name' }))).toEqual(['a', 'b', 'c']);
  });
  test('newest sorts by createdAt, tolerates invalid dates and ties by id', () => {
    const dated = [p('x', { createdAt: '2026-01-01T00:00:00Z' }), p('y', { createdAt: 'garbage' }), p('z', { createdAt: '2026-02-01T00:00:00Z' }), p('w', { createdAt: '2026-01-01T00:00:00Z' }), p('v')];
    expect(ids(selectProducts(dated, { sort: 'newest' }))).toEqual(['z', 'w', 'x', 'v', 'y']);
  });
  test('limit is applied last', () => {
    expect(ids(selectProducts(list, { sort: 'name', limit: 2 }))).toEqual(['a', 'b']);
  });
});

describe('categoryOptions', () => {
  test('one option per case-insensitive category with an order-independent label', () => {
    const a = categoryOptions([p('1', { category: 'mugs' }), p('2', { category: 'Mugs' }), p('3', { category: 'Hats' }), p('4', { category: null }), p('5')]);
    const b = categoryOptions([p('2', { category: 'Mugs' }), p('1', { category: 'mugs' }), p('3', { category: 'Hats' })]);
    expect(a).toEqual(b);
    expect(a).toEqual([{ key: 'hats', label: 'Hats' }, { key: 'mugs', label: 'Mugs' }]);
  });
  test('categoryKey trims and lowercases', () => expect(categoryKey('  MuGs ')).toBe('mugs'));
});

describe('normalizeCollection', () => {
  test('keeps valid settings and drops malformed ones', () => {
    expect(normalizeCollection({ source: 'featured', sort: 'name', limit: 12 })).toEqual({ source: 'featured', sort: 'name', limit: 12 });
    expect(normalizeCollection({ source: 'category', category: ' Mugs ' })).toEqual({ source: 'category', category: 'Mugs' });
    expect(normalizeCollection({ source: 'bogus', sort: 5, limit: 0 })).toEqual({});
    for (const limit of [0, 49, 1.5, '3', NaN, null]) expect(normalizeCollection({ limit })).toEqual({});
    expect(normalizeCollection({ source: 'featured', category: 'x'.repeat(81) })).toEqual({ source: 'featured' });
    expect(normalizeCollection(null)).toEqual({});
  });
});

describe('validSalePrice', () => {
  test('only a finite compare-at above the price is a sale', () => {
    expect(validSalePrice(p('a', { priceAmount: 10, compareAtPrice: 12 }))).toBe(12);
    for (const c of [10, 9, null, undefined, NaN, Infinity, '12' as unknown as number]) expect(validSalePrice(p('a', { priceAmount: 10, compareAtPrice: c }))).toBeNull();
  });
});
