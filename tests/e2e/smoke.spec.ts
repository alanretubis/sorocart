import { expect, test } from '@playwright/test';

const UNKNOWN_STORE_KEY = `GTESTNOSUCHSTORE${'A'.repeat(40)}`;

test('home page loads with the landing heading and no console errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));

  await page.goto('/');
  // A visitor (no stored wallet session) sees the landing page and the header's brand.
  await expect(page.getByRole('heading', { level: 1, name: 'Build your own online store in minutes' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'SoroCart' })).toBeVisible();
  await page.waitForLoadState('networkidle');

  expect(problems).toEqual([]);
});

test('an unknown public store shows the not-set-up message', async ({ page }) => {
  await page.goto(`/store/${UNKNOWN_STORE_KEY}`);
  await expect(page.getByText("This store hasn't been set up yet.")).toBeVisible();
});
