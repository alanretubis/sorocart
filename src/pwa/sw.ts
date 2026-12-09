/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import { NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig } from 'serwist';
import { tileUrlPattern } from '../lib/map/tileCacheRule.js';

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
const legacyRequestCaches = ['apis', 'cross-origin', 'next-data', 'others', 'start-url'];

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const existing = await caches.keys();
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
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    { matcher: ({ url, sameOrigin }) => sameOrigin && isPrivatePath(url.pathname), handler: networkOnly },
    { matcher: ({ url }) => mapTiles.test(url.href), handler: networkOnly },
    ...defaultCache,
  ],
});

serwist.addEventListeners();
