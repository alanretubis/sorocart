const defaultCaching = require('next-pwa/cache');
const { tileUrlPattern } = require('./src/lib/map/tileCacheRule.js');
const withPWA = require('next-pwa')({
  dest: 'public',
  cacheStartUrl: false,
  // The app router does not serve this manifest, so precaching it would fail the worker's install.
  buildExcludes: [/app-build-manifest\.json$/],
  runtimeCaching: [
    {
      // Serialized into sw.js, so it must stay self-contained. Repeated and trailing slashes are collapsed
      // (the server redirects those spellings to the canonical path, and Workbox would cache the redirect target).
      urlPattern: ({ url, sameOrigin }) => {
        if (!sameOrigin) return false;
        let path = url.pathname;
        try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
        path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
        return path === '/' || path === '/api/auth' || path.startsWith('/api/auth/') ||
          path === '/api/shopper' || path.startsWith('/api/shopper/') ||
          ['/api/store/layout', '/api/store/contact', '/api/store/newsletter'].includes(path) ||
          path === '/api/store/orders' || path.startsWith('/api/store/orders/') ||
          path === '/api/store/issues' ||
          ['/api/store/payment-settings', '/api/store/google-sign-in', '/api/store/billing'].includes(path) ||
          path.startsWith('/api/store/billing/') ||
          path === '/admin' || path.startsWith('/admin/') || path === '/api/admin' || path.startsWith('/api/admin/') ||
          path === '/discounts' ||
          path === '/api/store/discounts' || path.startsWith('/api/store/discounts/') ||
          /^\/store\/[^/]+\/(?:preview|cart|checkout|orders|order)(?:\/|$)/.test(path);
      },
      handler: 'NetworkOnly',
      method: 'GET',
    },
    {
      // Map tiles (the shopper's location, and the provider's terms) are never kept offline. The host comes
      // from NEXT_PUBLIC_MAP_TILE_URL at build time (OpenStreetMap by default), so another provider is covered.
      urlPattern: tileUrlPattern(process.env.NEXT_PUBLIC_MAP_TILE_URL),
      handler: 'NetworkOnly',
      method: 'GET',
    },
    ...defaultCaching,
  ],
  disable: process.env.NODE_ENV === 'development',
  register: true,
  skipWaiting: true,
  // Starter pictures in public/media are never precached, so the offline
  // cache does not grow with them.
  publicExcludes: ['!noprecache/**/*', '!media/**/*'],
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return ['/', '/store/:publicKey/preview/:path*', '/store/:publicKey/cart', '/store/:publicKey/checkout', '/store/:publicKey/order/:number', '/store/:publicKey/orders', '/api/auth/:path*', '/api/shopper/:path*', '/api/store/layout', '/api/store/contact', '/api/store/newsletter', '/api/store/orders', '/api/store/orders/:path*', '/api/store/issues', '/api/store/payment-settings', '/api/store/google-sign-in', '/api/store/billing', '/api/store/billing/:path*', '/admin/:path*', '/api/admin/:path*', '/discounts', '/api/store/discounts', '/api/store/discounts/:path*'].map((source) => ({
      source, headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
    }));
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

module.exports = withPWA(nextConfig);
