/// <reference lib="webworker" />
import { CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig, type SerwistPlugin } from 'serwist';
import { tileUrlPattern } from '../lib/map/tileCacheRule.js';
import { storefrontPath } from '../lib/stores/paths';
import { storeBrand } from '../lib/themePresets';
import {
  isLegacyStorefrontEntry, isPrivatePath, isStorefrontData, OFFLINE_STOREFRONT_HEADER, publicStorefrontKey,
  isUnavailablePage, PUBLISHED_STOREFRONT_HEADER, savedStoreKey, storefrontDataPath, unavailableStoreKey,
} from './storefront';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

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
    const name = storeBrand(snapshot?.theme, snapshot?.navigation).slice(0, 100);
    const slug = url.pathname.split('/')[3];
    // Each saved page of a store is listed: its name (when it has one) and handle, then the page.
    const label = `${name ? `${name} · ` : ''}${key}${slug ? ` · ${slug}` : ''}`;
    return `<li><a href="${storefrontPath(key, slug)}">${escapeHtml(label)}</a></li>`;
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

// Drops every saved page and data entry of one store.
async function forgetStore(key: string): Promise<void> {
  await Promise.all([pageCache, dataCache].map(async (name) => {
    const cache = await caches.open(name);
    await Promise.all((await cache.keys()).filter((saved) => savedStoreKey(new URL(saved.url)) === key)
      .map((saved) => cache.delete(saved)));
  }));
}

// A store the server says is temporarily unavailable (a data response's header): its saved pages and data are
// dropped, so they are not shown later offline. Those answers are never saved (cachePublic keeps only 200s marked
// published).
const forgetUnavailableStore: SerwistPlugin = {
  async fetchDidSucceed({ request, response }) {
    const key = unavailableStoreKey(new URL(request.url), response);
    if (key) await forgetStore(key);
    return response;
  },
};

// The unavailable page itself (a 200 marked by an attribute): never saved, and the store's saved copy is dropped.
const forgetUnavailablePage: SerwistPlugin = {
  async cacheWillUpdate({ request, response }) {
    if (!isUnavailablePage(await response.clone().text())) return response;
    const key = savedStoreKey(new URL(request.url));
    if (key) await forgetStore(key);
    return null;
  },
};

const storefrontPages = new NetworkFirst({
  cacheName: pageCache,
  plugins: [
    cachePublic('text/html', 512 * 1024), forgetUnavailablePage, new ExpirationPlugin({ maxEntries: 24, maxAgeSeconds: day }), offlinePage,
  ],
});

const storefrontData = new NetworkFirst({
  cacheName: dataCache,
  fetchOptions: { credentials: 'omit' },
  plugins: [
    cachePublic('application/json', 256 * 1024, true),
    new ExpirationPlugin({ maxEntries: 24, maxAgeSeconds: day }),
    forgetUnavailableStore,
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
    // Storefronts saved under a wallet address can never be read again: drop them from the page and data caches.
    await Promise.all([pageCache, dataCache].filter((name) => existing.includes(name)).map(async (name) => {
        const cache = await caches.open(name);
        await Promise.all((await cache.keys()).filter((request) => isLegacyStorefrontEntry(new URL(request.url)))
          .map((request) => cache.delete(request)));
      }));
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
