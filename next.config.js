const withPWA = require('next-pwa')({
  dest: 'public',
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
  distDir: process.env.NEXT_DIST_DIR || '.next',
}

module.exports = withPWA(nextConfig);
