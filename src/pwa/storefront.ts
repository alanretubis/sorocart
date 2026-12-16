import { HANDLE_PATTERN } from '../lib/stores/handle';

export const PUBLISHED_STOREFRONT_HEADER = 'X-SoroCart-Published-Storefront';
export const OFFLINE_STOREFRONT_HEADER = 'X-SoroCart-Offline-Storefront';
// On a storefront data response of a store that is temporarily unavailable: the worker saves nothing for it and
// drops what it saved before.
export const STORE_UNAVAILABLE_HEADER = 'X-SoroCart-Store-Unavailable';
// The same signal on a storefront page, which cannot set headers: an attribute on the unavailable page's <main>.
export const STORE_UNAVAILABLE_MARKER = 'data-store-unavailable';

// Only as an attribute of a <main> tag, with React's empty value: text React escaped (`&lt;`, `&quot;`) and the
// escaped quotes of inline flight data never match, so an owner's text cannot mark a page.
const UNAVAILABLE_PAGE = new RegExp(`<main(?:\\s[^<>]*)?\\s${STORE_UNAVAILABLE_MARKER}=""`);

export function isUnavailablePage(html: string): boolean {
  return UNAVAILABLE_PAGE.test(html);
}

const shopperPages = new Set(['preview', 'cart', 'checkout', 'order', 'orders']);

// `/s/{handle}` and its public sub-pages (a page slug); shopper and owner pages are never saved.
export function publicStorefrontKey(url: URL): string | null {
  const match = /^\/s\/([a-z0-9-]+)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(url.pathname);
  if (!match || !HANDLE_PATTERN.test(match[1]) || shopperPages.has(match[2]) || url.search !== '') return null;
  return match[1];
}

export function storefrontDataPath(resource: 'published' | 'products', key: string, offline: boolean): string {
  return `/api/store/${resource}?store=${encodeURIComponent(key)}${offline ? '&offline=1' : ''}`;
}

export function isStorefrontData(url: URL): boolean {
  if (url.pathname !== '/api/store/published' && url.pathname !== '/api/store/products') return false;
  const key = url.searchParams.get('store');
  return key !== null && HANDLE_PATTERN.test(key) && url.search === `?store=${key}&offline=1`;
}

// The store a saved page or data entry belongs to, else null.
export function savedStoreKey(url: URL): string | null {
  return publicStorefrontKey(url) ?? (isStorefrontData(url) ? url.searchParams.get('store') : null);
}

// The store whose saved copy must go, when a network response says the store is temporarily unavailable.
export function unavailableStoreKey(url: URL, response: Response): string | null {
  return response.headers.get(STORE_UNAVAILABLE_HEADER) === '1' ? savedStoreKey(url) : null;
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
