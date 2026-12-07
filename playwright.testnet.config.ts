import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { CIRCLE_TESTNET_ISSUER, TESTNET_HORIZON } from './tests/e2e/helpers/live-testnet';

export default defineConfig({
  ...base,
  testMatch: 'testnet-checkout.spec.ts',
  testIgnore: [],
  projects: base.projects?.filter((project) => project.name === 'desktop'),
  workers: 1,
  retries: 0,
  webServer: (Array.isArray(base.webServer) ? base.webServer : [])
    .filter((server) => server.url !== 'http://localhost:3102/__health')
    .map((server) => server.url === base.use?.baseURL ? {
      ...server,
      command: 'node_modules/.bin/next build && node_modules/.bin/next start -p 3100',
      env: {
        ...server.env,
        NEXT_PUBLIC_STELLAR_NETWORK: 'testnet',
        NEXT_PUBLIC_STELLAR_HORIZON_URL: TESTNET_HORIZON,
        STELLAR_HORIZON_URL: TESTNET_HORIZON,
        STELLAR_USDC_ISSUER: CIRCLE_TESTNET_ISSUER,
      },
      reuseExistingServer: false,
      timeout: 900_000,
    } : server),
});
