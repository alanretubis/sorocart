/// <reference lib="webworker" />
import { CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig, type SerwistPlugin } from 'serwist';
import { tileUrlPattern } from '../lib/map/tileCacheRule.js';
import {
  isStorefrontData, OFFLINE_STOREFRONT_HEADER, publicStorefrontKey,
  PUBLISHED_STOREFRONT_HEADER, storefrontDataPath,
} from './storefront';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

function isPrivatePath(pathname: string): boolean {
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
    /^\/store\/[^/]+\/(?:preview|cart|checkout|orders|order)(?:\/|$)/.test(path);
}

const mapTiles = tileUrlPattern(process.env.NEXT_PUBLIC_MAP_TILE_URL);
const networkOnly = new NetworkOnly();
const precacheEntries = self.__SW_MANIFEST;
const pageCachePrefix = 'sorocart-public-pages-';
// Saved HTML refers to the assets of the build that served it.
let buildVersion = 0;
for (const char of JSON.stringify(precacheEntries ?? [])) {
  buildVersion = (Math.imul(buildVersion, 31) + char.charCodeAt(0)) | 0;
}
const pageCache = `${pageCachePrefix}${(buildVersion >>> 0).toString(16)}`;
const dataCache = 'sorocart-public-data-v1';
const day = 24 * 60 * 60;

function cachePublic(contentType: string, maxBytes: number, requirePublished = false): SerwistPlugin {
  return {
    async cacheWillUpdate({ response }) {
      if (response.status !== 200 || response.redirected ||
        !response.headers.get('content-type')?.startsWith(contentType) ||
        (requirePublished && response.headers.get(PUBLISHED_STOREFRONT_HEADER) !== '1')) return null;

      const reader = response.clone().body?.getReader();
      if (!reader) return null;
      let bytes = 0;
      while (bytes <= maxBytes) {
        const { done, value } = await reader.read();
        if (done) return response;
        bytes += value.byteLength;
      }
      void reader.cancel().catch(() => undefined);
      return null;
    },
  };
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

async function offlineHome(): Promise<Response> {
  const pages = await caches.open(pageCache);
  const data = await caches.open(dataCache);
  const links = await Promise.all((await pages.keys()).map(async (request) => {
    const url = new URL(request.url);
    const key = publicStorefrontKey(url);
    if (!key || url.origin !== self.location.origin) return '';
    const saved = await data.match(storefrontDataPath('published', key, true));
    const savedAt = Date.parse(saved?.headers.get('date') ?? '');
    if (!saved || !Number.isFinite(savedAt) || Date.now() - savedAt >= day * 1000) return '';
    const snapshot = await saved.json().catch(() => null);
    const brand: unknown = snapshot?.navigation?.brand;
    const name = typeof brand === 'string' && brand.trim() ? brand.trim().slice(0, 100) : `Store …${key.slice(-8)}`;
    const slug = url.pathname.split('/')[3];
    return `<li><a href="${url.pathname}">${escapeHtml(name)}${slug ? ` · ${slug}` : ''}</a></li>`;
  }));
  const available = links.filter(Boolean).join('');
  const content = available
    ? `<p>Open a storefront saved on this device.</p><ul>${available}</ul>`
    : '<p>Open a published storefront when you’re back online to save it for later.</p>';
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SoroCart offline</title></head><body><main><h1>You’re offline</h1>${content}</main></body></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const offlinePage = { handlerDidError: offlineHome };

const storefrontPages = new NetworkFirst({
  cacheName: pageCache,
  plugins: [cachePublic('text/html', 512 * 1024), new ExpirationPlugin({ maxEntries: 24, maxAgeSeconds: day }), offlinePage],
});

const storefrontData = new NetworkFirst({
  cacheName: dataCache,
  fetchOptions: { credentials: 'omit' },
  plugins: [
    cachePublic('application/json', 256 * 1024, true),
    new ExpirationPlugin({ maxEntries: 24, maxAgeSeconds: day }),
    {
      cachedResponseWillBeUsed({ cachedResponse }) {
        if (!cachedResponse) return undefined;
        const headers = new Headers(cachedResponse.headers);
        headers.set(OFFLINE_STOREFRONT_HEADER, '1');
        return new Response(cachedResponse.body, { status: cachedResponse.status, headers });
      },
    },
  ],
});

const bundledMedia = new CacheFirst({
  cacheName: 'sorocart-starter-media-v1',
  plugins: [cachePublic('image/svg+xml', 24 * 1024), new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: day })],
});
const legacyRequestCaches = ['apis', 'cross-origin', 'next-data', 'others', 'start-url'];

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const existing = await caches.keys();
    await Promise.all(existing
      .filter((name) => name.startsWith(pageCachePrefix) && name !== pageCache)
      .map((name) => caches.delete(name)));
    await Promise.all(legacyRequestCaches.filter((name) => existing.includes(name)).map(async (name) => {
      const cache = await caches.open(name);
      const requests = await cache.keys();
      await Promise.all(requests.filter((request) => {
        const url = new URL(request.url);
        return (url.origin === self.location.origin && isPrivatePath(url.pathname)) || mapTiles.test(url.href);
      }).map((request) => cache.delete(request)));
    }));
  })());
});

const serwist = new Serwist({
  precacheEntries,
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    {
      matcher: ({ url, sameOrigin, request }) => sameOrigin && url.pathname === '/' && request.mode === 'navigate',
      handler: new NetworkOnly({ plugins: [offlinePage] }),
    },
    { matcher: ({ url, sameOrigin }) => sameOrigin && isPrivatePath(url.pathname), handler: networkOnly },
    { matcher: ({ url }) => mapTiles.test(url.href), handler: networkOnly },
    {
      matcher: ({ url, sameOrigin, request }) => sameOrigin && publicStorefrontKey(url) !== null &&
        !request.headers.has('RSC') && (request.mode === 'navigate' || request.headers.get('Accept') === 'text/html'),
      handler: storefrontPages,
    },
    { matcher: ({ url, sameOrigin }) => sameOrigin && isStorefrontData(url), handler: storefrontData },
    {
      matcher: ({ url, sameOrigin, request }) => sameOrigin && request.destination === 'image' &&
        /^\/media\/[a-z]+\/[a-z0-9-]+\.svg$/.test(url.pathname) && !url.search,
      handler: bundledMedia,
    },
  ],
});

serwist.addEventListeners();
