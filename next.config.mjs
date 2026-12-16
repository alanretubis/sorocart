import withSerwistInit from '@serwist/next';

const withSerwist = withSerwistInit({
  swSrc: 'src/pwa/sw.ts',
  swDest: 'public/sw.js',
  disable: process.env.NODE_ENV === 'development',
  // App Router registration lives in ServiceWorkerRegistration.
  register: false,
  reloadOnOnline: false,
  globPublicPatterns: ['manifest.json', 'icons/**/*'],
  exclude: [/\.map$/, /^manifest.*\.js$/, /app-build-manifest\.json$/],
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return ['/', '/store/:publicKey/preview/:path*', '/store/:publicKey/cart', '/store/:publicKey/checkout', '/store/:publicKey/order/:number', '/store/:publicKey/orders', '/s/:handle', '/s/:handle/:slug', '/s/:handle/preview/:path*', '/s/:handle/cart', '/s/:handle/checkout', '/s/:handle/order/:number', '/s/:handle/orders', '/api/auth/:path*', '/api/shopper/:path*', '/api/store/layout', '/api/store/contact', '/api/store/newsletter', '/api/store/orders', '/api/store/orders/:path*', '/api/store/issues', '/api/store/payment-settings', '/api/store/google-sign-in', '/api/store/billing', '/api/store/billing/:path*', '/admin/:path*', '/api/admin/:path*', '/discounts', '/api/store/discounts', '/api/store/discounts/:path*', '/api/stores', '/api/stores/:path*'].map((source) => ({
      source, headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
    }));
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Set by Dockerfile.production: only the files the server needs.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' } : {}),
}

export default withSerwist(nextConfig);
