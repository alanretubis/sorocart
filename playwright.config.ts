import { defineConfig } from '@playwright/test';
import { assertTestDatabaseUrl } from './tests/e2e/helpers/test-db-url';

const PORT = 3100;
// Throws at load time unless the URL targets exactly `sorocart_test`.
const TEST_DATABASE_URL = assertTestDatabaseUrl(
  process.env.E2E_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/sorocart_test?schema=public',
);

// The e2e app is built into its own directory so it never touches the
// development build in `.next` (the dev server on port 3000 keeps running).

export default defineConfig({
  testDir: 'tests/e2e',
  retries: process.env.CI ? 1 : 0,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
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
  webServer: {
    command: `npx next build && npx next start -p ${PORT}`,
    env: { NEXT_DIST_DIR: '.next-e2e', DATABASE_URL: TEST_DATABASE_URL },
    url: `http://localhost:${PORT}`,
    // Opt-in: a server already on this port may have been built against another database.
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1' && !process.env.CI,
    timeout: 300_000,
  },
});
