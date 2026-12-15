/** @jest-environment node */
import {
  isLegacyStorefrontEntry, isPrivatePath, isStorefrontData, publicStorefrontKey, savedStoreKey, STORE_UNAVAILABLE_HEADER,
  storefrontDataPath, unavailableStoreKey, isUnavailablePage, STORE_UNAVAILABLE_MARKER,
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

describe('an unavailable store in the offline copy', () => {
  const url = (path: string) => new URL(path, 'https://shop.test');
  const marked = (value: string | null) => new Response('{}', { headers: value === null ? {} : { [STORE_UNAVAILABLE_HEADER]: value } });

  test('savedStoreKey names the store of each saved page and data entry, and nothing else', () => {
    expect(savedStoreKey(url('/s/cedar-goods'))).toBe('cedar-goods');
    expect(savedStoreKey(url('/s/cedar-goods/about'))).toBe('cedar-goods');
    expect(savedStoreKey(url('/api/store/published?store=cedar-goods&offline=1'))).toBe('cedar-goods');
    expect(savedStoreKey(url('/api/store/products?store=cedar-goods&offline=1'))).toBe('cedar-goods');
    expect(savedStoreKey(url('/api/store/published?store=cedar-goods'))).toBeNull();
    expect(savedStoreKey(url('/s/cedar-goods/cart'))).toBeNull();
    expect(savedStoreKey(url('/'))).toBeNull();
  });

  test('a response marked unavailable names the store to forget; an unmarked one names none', () => {
    expect(unavailableStoreKey(url('/s/cedar-goods/about'), marked('1'))).toBe('cedar-goods');
    expect(unavailableStoreKey(url('/api/store/published?store=cedar-goods&offline=1'), marked('1'))).toBe('cedar-goods');
    expect(unavailableStoreKey(url('/s/cedar-goods'), marked(null))).toBeNull();
    expect(unavailableStoreKey(url('/s/cedar-goods'), marked('0'))).toBeNull();
    expect(unavailableStoreKey(url('/'), marked('1'))).toBeNull();
  });
});

test('isUnavailablePage spots the unavailable page by its marker attribute only', () => {
  expect(STORE_UNAVAILABLE_MARKER).toBe('data-store-unavailable');
  expect(isUnavailablePage('<main data-store-unavailable=""><h1>This store is temporarily unavailable.</h1></main>')).toBe(true);
  expect(isUnavailablePage('<main><h1>Lamp Shop</h1><p>This store is temporarily unavailable.</p></main>')).toBe(false);
});

test('isUnavailablePage ignores the marker text anywhere but as an attribute of <main>', () => {
  // As rendered by React: the attribute with an empty value, beside the class.
  expect(isUnavailablePage('<body><main data-store-unavailable="" class="flex"><h1>x</h1></main></body>')).toBe(true);
  expect(isUnavailablePage('<main class="flex" data-store-unavailable=""><h1>x</h1></main>')).toBe(true);
  // Owner text in the page body, and the same string in the RSC flight data, are not the marker.
  expect(isUnavailablePage('<main><p>data-store-unavailable=&quot;&quot;</p><p>data-store-unavailable=""</p></main>')).toBe(false);
  expect(isUnavailablePage('<script>self.__next_f.push([1,"{\\"text\\":\\"<main data-store-unavailable=\\\\\\"\\\\\\">\\"}"])</script>')).toBe(false);
  expect(isUnavailablePage('<div data-store-unavailable=""></div>')).toBe(false);
});
