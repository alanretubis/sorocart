const defaultCaching = require('next-pwa/cache');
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
          path === '/api/store/payment-settings' ||
          /^\/store\/[^/]+\/(?:preview|cart|checkout|order)(?:\/|$)/.test(path);
      },
      handler: 'NetworkOnly',
      method: 'GET',
    },
    {
      // Map tiles (the shopper's location, and the provider's terms) are never kept offline. Serialized into
      // sw.js like the rule above: OpenStreetMap's tile host, and the browser tests' stand-in on port 3103.
      urlPattern: ({ url }) => /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname) || (url.hostname === 'localhost' && url.port === '3103'),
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
    return ['/', '/store/:publicKey/preview/:path*', '/store/:publicKey/cart', '/store/:publicKey/checkout', '/store/:publicKey/order/:number', '/api/auth/:path*', '/api/shopper/:path*', '/api/store/layout', '/api/store/contact', '/api/store/newsletter', '/api/store/orders', '/api/store/orders/:path*', '/api/store/payment-settings'].map((source) => ({
      source, headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
    }));
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

module.exports = withPWA(nextConfig);
