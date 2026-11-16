/** @jest-environment node */
import { productInput, assertCompareAtPair } from '@/lib/productInput';
import { ApiError } from '@/lib/auth/http';

const create = (extra: Record<string, unknown> = {}) => productInput({ name: 'Mug', priceAmount: 10, ...extra }, true);
const rejects = (fn: () => unknown) => { try { fn(); } catch (e) { expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(400); return; } throw new Error('expected rejection'); };

describe('merchandising fields', () => {
  test('are omitted when absent so database defaults apply', () => {
    const data = create();
    expect(data).not.toHaveProperty('category');
    expect(data).not.toHaveProperty('featured');
    expect(data).not.toHaveProperty('compareAtPrice');
  });
  test('category is trimmed, blank becomes null, 80 characters is the limit', () => {
    expect(create({ category: '  Mugs  ' }).category).toBe('Mugs');
    expect(create({ category: '   ' }).category).toBeNull();
    expect(create({ category: null }).category).toBeNull();
    expect(create({ category: 'a'.repeat(80) }).category).toHaveLength(80);
    rejects(() => create({ category: 'a'.repeat(81) }));
    rejects(() => create({ category: 5 }));
  });
  test('featured must be a boolean', () => {
    expect(create({ featured: true }).featured).toBe(true);
    rejects(() => create({ featured: 'yes' }));
    rejects(() => create({ featured: null }));
  });
  test('compareAtPrice must be finite and positive; null clears it', () => {
    expect(create({ compareAtPrice: 12.5 }).compareAtPrice).toBe(12.5);
    expect(create({ compareAtPrice: null }).compareAtPrice).toBeNull();
    for (const bad of [0, -1, '12', Infinity, NaN, true]) rejects(() => create({ compareAtPrice: bad }));
  });
  test('partial updates only carry the fields that were sent', () => {
    expect(productInput({ category: 'Home' })).toEqual({ category: 'Home' });
    expect(productInput({ compareAtPrice: null })).toEqual({ compareAtPrice: null });
  });
});

describe('assertCompareAtPair', () => {
  test('accepts null and strictly greater amounts', () => {
    expect(() => assertCompareAtPair(10, null)).not.toThrow();
    expect(() => assertCompareAtPair(10, 10.01)).not.toThrow();
  });
  test('rejects equal or lower compare-at amounts with 400', () => {
    rejects(() => assertCompareAtPair(10, 10));
    rejects(() => assertCompareAtPair(10, 9));
  });
  test('create validates the pair when both are supplied', () => {
    rejects(() => create({ compareAtPrice: 10 }));
    expect(create({ compareAtPrice: 11 }).compareAtPrice).toBe(11);
  });
});
