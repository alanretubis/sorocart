/** @jest-environment node */
import { priceCart, ProductRow } from '@/lib/shopper/cartPricing';

const p = (id: string, over: Partial<ProductRow> = {}): ProductRow => ({ id, name: `Product ${id}`, imageUrl: null, priceAmount: 0.1, priceAssetCode: 'XLM', inventory: 10, ...over });

test('prices lines and totals exactly (3 x 0.1 = 0.3)', () => {
  const r = priceCart([{ productId: 'a', quantity: 3 }], [p('a')]);
  expect(r.lines[0].lineTotal.toString()).toBe('0.3');
  expect(r.total?.toString()).toBe('0.3');
  expect(r.assetCode).toBe('XLM');
  expect(r.issues).toEqual([]);
});

test('sums several lines and keeps unit price, name and available stock', () => {
  const r = priceCart([{ productId: 'a', quantity: 2 }, { productId: 'b', quantity: 1 }], [p('a', { priceAmount: 5 }), p('b', { priceAmount: 2.5, inventory: 4 })]);
  expect(r.total?.toString()).toBe('12.5');
  expect(r.lines.map((l) => [l.name, l.unitPrice.toString(), l.available])).toEqual([['Product a', '5', 10], ['Product b', '2.5', 4]]);
});

test('a missing product is flagged and dropped from the lines', () => {
  const r = priceCart([{ productId: 'gone', quantity: 1 }, { productId: 'a', quantity: 1 }], [p('a')]);
  expect(r.lines.map((l) => l.productId)).toEqual(['a']);
  expect(r.issues).toEqual([expect.objectContaining({ productId: 'gone', code: 'missing' })]);
});

test('an out-of-stock product is flagged and the line is kept', () => {
  const r = priceCart([{ productId: 'a', quantity: 1 }], [p('a', { inventory: 0 })]);
  expect(r.lines).toHaveLength(1);
  expect(r.issues).toEqual([expect.objectContaining({ productId: 'a', code: 'out-of-stock' })]);
});

test('a quantity above stock is flagged as insufficient with the available count', () => {
  const r = priceCart([{ productId: 'a', quantity: 5 }], [p('a', { inventory: 2 })]);
  expect(r.lines[0].available).toBe(2);
  expect(r.issues).toEqual([expect.objectContaining({ productId: 'a', code: 'insufficient-stock', message: expect.stringContaining('2') })]);
});

test('mixed asset codes have no total or asset code and are flagged once', () => {
  const r = priceCart([{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 1 }], [p('a'), p('b', { priceAssetCode: 'USDC' })]);
  expect(r.total).toBeNull();
  expect(r.assetCode).toBeNull();
  expect(r.issues.filter((i) => i.code === 'mixed-assets')).toHaveLength(1);
});

test('an empty cart has no total', () => {
  const r = priceCart([], []);
  expect(r).toEqual({ lines: [], total: null, assetCode: null, issues: [] });
});
