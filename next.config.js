const defaultCaching = require('next-pwa/cache');
const withPWA = require('next-pwa')({
  dest: 'public',
  cacheStartUrl: false,
  // The app router does not serve this manifest, so precaching it would fail the worker's install.
  buildExcludes: [/app-build-manifest\.json$/],
  runtimeCaching: [
    {
      urlPattern: ({ url, sameOrigin }) => sameOrigin && (
        url.pathname === '/' || url.pathname.startsWith('/api/auth/') ||
        ['/api/store/layout', '/api/store/contact', '/api/store/newsletter'].includes(url.pathname) ||
        /^\/store\/[^/]+\/preview(?:\/|$)/.test(url.pathname)
      ),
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
    return ['/', '/store/:publicKey/preview/:path*', '/api/auth/:path*', '/api/store/layout', '/api/store/contact', '/api/store/newsletter'].map((source) => ({
      source, headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
    }));
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

module.exports = withPWA(nextConfig);
