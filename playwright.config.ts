import { defineConfig } from '@playwright/test';
import { Keypair } from '@stellar/stellar-sdk';
import { randomUUID } from 'node:crypto';
import { resolveTestDatabaseUrl } from './tests/e2e/helpers/test-db-url';
import { TEST_USDC_ISSUER } from './tests/e2e/helpers/test-stellar';

const PORT = 3100;
// One platform admin email per run, shared with the workers; tests/e2e/global-setup.ts seeds and signs it in.
process.env.E2E_PLATFORM_ADMIN_EMAIL ??= `e2e-admin-${randomUUID()}@example.com`;
// Throws at load time unless the URL targets exactly `sorocart_test`.
const TEST_DATABASE_URL = resolveTestDatabaseUrl();

// The e2e app is built into its own directory so it never touches the
// development build in `.next` (the dev server on port 3000 keeps running).

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  testIgnore: '**/testnet-checkout.spec.ts',
  retries: process.env.CI ? 1 : 0,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: process.env.E2E_TRACE === 'off' ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 667 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: [
    {
      // Stands in for Google's OAuth endpoints (shopper sign-in); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeGoogleServer.mjs',
      url: 'http://localhost:3101/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for Horizon (Stellar payment checking); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeHorizonServer.mjs',
      url: 'http://localhost:3102/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for the OpenStreetMap tile server (map pictures); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeTileServer.mjs',
      url: 'http://localhost:3103/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for Cloudflare R2 (picture uploads); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeR2Server.mjs',
      url: 'http://localhost:3104/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for Fystack (wallets SoroCart creates for owners); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeFystackServer.mjs',
      env: { TEST_USDC_ISSUER },
      url: 'http://localhost:3105/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for Gaian (bank payouts); never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeGaianServer.mjs',
      env: { TEST_USDC_ISSUER },
      url: 'http://localhost:3107/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Stands in for Trustless Work and the contracts it runs; never started outside the browser tests.
      command: 'node tests/e2e/helpers/fakeEscrowServer.mjs',
      env: { TEST_USDC_ISSUER },
      url: 'http://localhost:3106/__health',
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
    },
    {
      // Keep idle keep-alive sockets open longer than the Playwright client reuses them, to avoid ECONNRESET.
      command: `npm run build && node_modules/.bin/next start -p ${PORT} --keepAliveTimeout 75000`,
      env: {
        NEXT_DIST_DIR: '.next-e2e', DATABASE_URL: TEST_DATABASE_URL, NEXTAUTH_URL: `http://localhost:${PORT}`,
        GAIAN_QR_PREVIEW: process.env.E2E_GAIAN_QR_PREVIEW === '1' ? '1' : '0',
        SHOPPER_GOOGLE_CREDENTIAL_KEY: Buffer.alloc(32, 1).toString('base64'),
        GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret',
        GOOGLE_AUTH_URL: 'http://localhost:3101/authorize', GOOGLE_TOKEN_URL: 'http://localhost:3101/token', GOOGLE_ISSUER: 'http://localhost:3101',
        SHOPPER_EMAIL_FROM: 'SoroCart Test <test@example.com>', RESEND_API_KEY: 'test-email-key', SHOPPER_EMAIL_TEST_URL: 'http://localhost:3101/email',
        STELLAR_HORIZON_URL: 'http://localhost:3102', STELLAR_USDC_ISSUER: TEST_USDC_ISSUER,
        NEXT_PUBLIC_MAP_TILE_URL: 'http://localhost:3103/{z}/{x}/{y}.png',
        R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test-r2-id', R2_SECRET_ACCESS_KEY: 'test-r2-secret', R2_BUCKET: 'pictures',
        R2_PUBLIC_URL: 'http://localhost:3104/pictures', R2_TEST_ENDPOINT: 'http://localhost:3104',
        FYSTACK_API_KEY: 'test-fystack-key', FYSTACK_API_SECRET: 'test-fystack-secret', FYSTACK_TEST_ENDPOINT: 'http://localhost:3105',
        GAIAN_API_KEY: 'test-gaian-key', GAIAN_API_SECRET: 'test-gaian-secret', GAIAN_TEST_ENDPOINT: 'http://localhost:3107',
        // A throwaway key for the stand-in only.
        TRUSTLESS_WORK_API_KEY: 'test-escrow-key', ESCROW_SIGNER_SECRET: Keypair.random().secret(), ESCROW_TEST_ENDPOINT: 'http://localhost:3106',
        // Reflector is a real network service; approximate-prices.spec.ts answers /api/rates itself.
        APPROXIMATE_PRICES: 'off',
        // Two stores per owner, so the browser tests can switch between stores and reach the limit.
        MAX_STORES_PER_OWNER: '2',
        // Billing status honours the x-sorocart-test-now header, so store-availability.spec.ts can move the clock.
        E2E_CLOCK: '1',
      },
      url: `http://localhost:${PORT}`,
      // Opt-in: a server already on this port may have been built against another database.
      reuseExistingServer: process.env.E2E_REUSE_SERVER === '1' && !process.env.CI,
      timeout: 600_000,
    },
  ],
});
