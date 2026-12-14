import { expect, test } from '@playwright/test';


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

test('an unknown store handle is the 404 page', async ({ page }) => {
  const res = await page.goto('/s/no-such-store-handle');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
});
