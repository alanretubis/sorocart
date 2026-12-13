import { filterAndSortProducts, parseListingParams } from '@/lib/productListing';
import { ProductDTO } from '@/types/product';

const p = (id: string, name: string, priceAmount: number, description: string | null = null): ProductDTO => ({
  id, name, description, priceAmount, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 1,
});

describe('parseListingParams', () => {
  test('uses the first value of an array', () => {
    expect(parseListingParams({ q: ['mug', 'x'], sort: ['name', 'price-asc'] })).toEqual({ q: 'mug', sort: 'name' });
  });
  test('trims whitespace', () => {
    expect(parseListingParams({ q: '  mug  ' }).q).toBe('mug');
    expect(parseListingParams({ q: `"'%41%` }).q).toBe(`"'%41%`);
  });
  test('cuts a 5,000 character query to 100', () => {
    expect(parseListingParams({ q: 'a'.repeat(5000) }).q).toHaveLength(100);
  });
  test('an unknown sort is default', () => {
    expect(parseListingParams({ sort: 'unsupported' }).sort).toBe('default');
  });
  test('missing params give an empty query and default sort', () => {
    expect(parseListingParams({})).toEqual({ q: '', sort: 'default' });
  });
});

describe('filterAndSortProducts', () => {
  const items = [p('1', 'Ceramic Mug', 5, 'Blue'), p('2', 'steel bottle', 3), p('3', 'Mug warmer', 5, 'keeps WARM'), p('4', 'Apple', 9)];
  const ids = (list: ProductDTO[]) => list.map((x) => x.id);

  test('matches name and description case-insensitively', () => {
    expect(ids(filterAndSortProducts(items, 'MUG', 'default'))).toEqual(['1', '3']);
    expect(ids(filterAndSortProducts(items, 'warm', 'default'))).toEqual(['3']);
    expect(ids(filterAndSortProducts(items, 'blue', 'default'))).toEqual(['1']);
  });
  test('an empty query returns all', () => {
    expect(filterAndSortProducts(items, '', 'default')).toHaveLength(4);
  });
  test('sorts by price', () => {
    expect(ids(filterAndSortProducts(items, '', 'price-asc'))).toEqual(['2', '1', '3', '4']);
    expect(ids(filterAndSortProducts(items, '', 'price-desc'))).toEqual(['4', '1', '3', '2']);
  });
  test('sorts by name A-Z ignoring case', () => {
    expect(ids(filterAndSortProducts(items, '', 'name'))).toEqual(['4', '1', '3', '2']);
  });
  test('equal keys keep the original order', () => {
    const same = [p('a', 'X', 1), p('b', 'x', 1), p('c', 'X', 1)];
    expect(ids(filterAndSortProducts(same, '', 'price-asc'))).toEqual(['a', 'b', 'c']);
    expect(ids(filterAndSortProducts(same, '', 'name'))).toEqual(['a', 'b', 'c']);
  });
  test('does not mutate the input', () => {
    const copy = [...items];
    filterAndSortProducts(items, '', 'price-desc');
    expect(items).toEqual(copy);
  });
});

test('applies category, stock and sale filters before newest sorting', () => {
  const products: ProductDTO[] = [
    { ...p('fixture', 'Mug', 2), id: 'old', category: 'Mugs', inventory: 2, priceAmount: 2, compareAtPrice: 5, createdAt: '2026-01-01' },
    { ...p('fixture', 'Mug', 2), id: 'new', category: 'mugs', inventory: 2, priceAmount: 2, compareAtPrice: 5, createdAt: '2026-02-01' },
    { ...p('fixture', 'Mug', 2), id: 'hat', category: 'Hats', inventory: 2, priceAmount: 2, compareAtPrice: 5 },
    { ...p('fixture', 'Mug', 2), id: 'sold', category: 'Mugs', inventory: 0, priceAmount: 2, compareAtPrice: 5 },
    { ...p('fixture', 'Mug', 2), id: 'regular', category: 'Mugs', inventory: 2, priceAmount: 2 },
  ];
  const params = parseListingParams({ sort: 'newest', category: ' Mugs ', inStock: '1', onSale: '1' });
  expect(filterAndSortProducts(products, params.q, params.sort, params).map(({ id }) => id)).toEqual(['new', 'old']);
});
