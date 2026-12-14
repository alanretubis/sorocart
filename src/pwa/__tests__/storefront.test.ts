/** @jest-environment node */
import {
  isLegacyStorefrontEntry, isPrivatePath, isStorefrontData, publicStorefrontKey, storefrontDataPath,
} from '../storefront';

const key = (path: string) => publicStorefrontKey(new URL(path, 'https://shop.test'));

describe('publicStorefrontKey', () => {
  test('reads the handle from /s/{handle} and its public sub-pages', () => {
    expect(key('/s/cedar-goods')).toBe('cedar-goods');
    expect(key('/s/cedar-goods/about')).toBe('cedar-goods');
  });

  test('ignores shopper and owner pages, queries and the old wallet address', () => {
    for (const page of ['preview', 'cart', 'checkout', 'order', 'orders']) {
      expect(key(`/s/cedar-goods/${page}`)).toBeNull();
    }
    expect(key('/s/cedar-goods?x=1')).toBeNull();
    expect(key('/s/cedar-goods/a/b')).toBeNull();
    expect(key(`/store/G${'A'.repeat(55)}`)).toBeNull();
    expect(key('/')).toBeNull();
  });
});

describe('storefront data paths', () => {
  test('are keyed by store=, not publicKey=', () => {
    expect(storefrontDataPath('published', 'cedar-goods', true)).toBe('/api/store/published?store=cedar-goods&offline=1');
    expect(storefrontDataPath('products', 'cedar-goods', false)).toBe('/api/store/products?store=cedar-goods');
  });

  test('only the offline copy of a handle is saved', () => {
    const data = (path: string) => isStorefrontData(new URL(path, 'https://shop.test'));
    expect(data('/api/store/published?store=cedar-goods&offline=1')).toBe(true);
    expect(data('/api/store/products?store=cedar-goods&offline=1')).toBe(true);
    expect(data('/api/store/published?store=cedar-goods')).toBe(false);
    expect(data(`/api/store/published?publicKey=G${'A'.repeat(55)}&offline=1`)).toBe(false);
    expect(data('/api/store/layout?store=cedar-goods&offline=1')).toBe(false);
  });
});

describe('isPrivatePath', () => {
  test.each([
    '/s/cedar-goods/preview', '/s/cedar-goods/preview/about', '/s/cedar-goods/cart', '/s/cedar-goods/checkout',
    '/s/cedar-goods/order/12', '/s/cedar-goods/orders', '/s/cedar-goods//cart/', '/s/cedar-goods/%63art',
    '/store/GABC/preview', '/store/GABC/cart', '/store/GABC/checkout', '/store/GABC/order/1', '/store/GABC/orders',
    '/', '/api/shopper/cart', '/admin',
  ])('%s is private', (path) => expect(isPrivatePath(path)).toBe(true));

  test.each(['/s/cedar-goods', '/s/cedar-goods/about', '/s/cedar-goods/preview-sale', '/s/cart/about'])(
    '%s may be cached', (path) => expect(isPrivatePath(path)).toBe(false),
  );
});

describe('isLegacyStorefrontEntry', () => {
  test('matches wallet-keyed pages and data saved before the handle switch', () => {
    const legacy = (href: string) => isLegacyStorefrontEntry(new URL(href, 'https://shop.test'));
    expect(legacy(`/store/G${'A'.repeat(55)}`)).toBe(true);
    expect(legacy(`/api/store/published?publicKey=G${'A'.repeat(55)}&offline=1`)).toBe(true);
    expect(legacy('/s/cedar-goods')).toBe(false);
    expect(legacy('/api/store/published?store=cedar-goods&offline=1')).toBe(false);
  });
});
