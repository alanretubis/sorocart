import { expect, test } from '@playwright/test';

const UNKNOWN_STORE_KEY = 'GTESTNOSUCHSTORE'.padEnd(56, 'A');

test('home page loads with the SoroCart heading and no console errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /SoroCart/ }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');

  expect(problems).toEqual([]);
});

test('an unknown public store shows the not-set-up message', async ({ page }) => {
  expect(UNKNOWN_STORE_KEY).toHaveLength(56);
  await page.goto(`/store/${UNKNOWN_STORE_KEY}`);
  await expect(page.getByText("This store hasn't been set up yet.")).toBeVisible();
});
