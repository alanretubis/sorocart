export const PUBLISHED_STOREFRONT_HEADER = 'X-SoroCart-Published-Storefront';
export const OFFLINE_STOREFRONT_HEADER = 'X-SoroCart-Offline-Storefront';

const shopperPages = new Set(['preview', 'cart', 'checkout', 'order', 'orders']);
const handlePattern = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;

// `/s/{handle}` and its public sub-pages (a page slug); shopper and owner pages are never saved.
export function publicStorefrontKey(url: URL): string | null {
  const match = /^\/s\/([a-z0-9-]+)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(url.pathname);
  if (!match || !handlePattern.test(match[1]) || shopperPages.has(match[2]) || url.search !== '') return null;
  return match[1];
}

export function storefrontDataPath(resource: 'published' | 'products', key: string, offline: boolean): string {
  return `/api/store/${resource}?store=${encodeURIComponent(key)}${offline ? '&offline=1' : ''}`;
}

export function isStorefrontData(url: URL): boolean {
  if (url.pathname !== '/api/store/published' && url.pathname !== '/api/store/products') return false;
  const key = url.searchParams.get('store');
  return key !== null && handlePattern.test(key) && url.search === `?store=${key}&offline=1`;
}

// Entries saved when storefronts were keyed by wallet (`/store/{wallet}`, `?publicKey=`): dropped on activate.
export function isLegacyStorefrontEntry(url: URL): boolean {
  return url.pathname.startsWith('/store/') || url.searchParams.has('publicKey');
}

// Paths the worker never answers from a cache: account, shopper and owner data, and the owner's draft and
// shopper pages of a storefront (the old `/store/{wallet}/…` too, so a stale client's request stays private).
export function isPrivatePath(pathname: string): boolean {
  let path = pathname;
  try { path = decodeURIComponent(path); } catch { /* use the URL as sent */ }
  path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  return path === '/' || path === '/api/auth' || path.startsWith('/api/auth/') ||
    path === '/api/shopper' || path.startsWith('/api/shopper/') ||
    ['/api/store/layout', '/api/store/contact', '/api/store/newsletter'].includes(path) ||
    path === '/api/store/orders' || path.startsWith('/api/store/orders/') ||
    path === '/api/store/issues' ||
    ['/api/store/payment-settings', '/api/store/google-sign-in', '/api/store/billing'].includes(path) ||
    path.startsWith('/api/store/billing/') ||
    path === '/admin' || path.startsWith('/admin/') || path === '/api/admin' || path.startsWith('/api/admin/') ||
    path === '/discounts' || path === '/api/store/discounts' || path.startsWith('/api/store/discounts/') ||
    /^\/(?:s|store)\/[^/]+\/(?:preview|cart|checkout|orders|order)(?:\/|$)/.test(path);
}
