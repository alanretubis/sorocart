export const PUBLISHED_STOREFRONT_HEADER = 'X-SoroCart-Published-Storefront';
export const OFFLINE_STOREFRONT_HEADER = 'X-SoroCart-Offline-Storefront';

const shopperPages = new Set(['preview', 'cart', 'checkout', 'order', 'orders']);
const stellarAddress = /^G[A-Z2-7]{55}$/;

export function publicStorefrontKey(url: URL): string | null {
  const match = /^\/store\/(G[A-Z2-7]{55})(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(url.pathname);
  if (!match || shopperPages.has(match[2]) || url.search !== '') return null;
  return match[1];
}

export function storefrontDataPath(resource: 'published' | 'products', key: string, offline: boolean): string {
  return `/api/store/${resource}?publicKey=${encodeURIComponent(key)}${offline ? '&offline=1' : ''}`;
}

export function isStorefrontData(url: URL): boolean {
  if (url.pathname !== '/api/store/published' && url.pathname !== '/api/store/products') return false;
  const key = url.searchParams.get('publicKey');
  return key !== null && stellarAddress.test(key) &&
    url.search === `?publicKey=${key}&offline=1`;
}
