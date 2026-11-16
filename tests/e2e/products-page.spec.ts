import AxeBuilder from '@axe-core/playwright';
import { test as bare, expect as bareExpect } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder } from './helpers/blocks';
import { openProductManager } from './helpers/builder';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';

async function seed(api: StoreApi): Promise<void> {
  await api.addProduct({ name: 'Blue Mug', priceAmount: 5, compareAtPrice: 9, category: 'Kitchen', featured: true, description: 'Holds hot tea' });
  await api.addProduct({ name: 'Frying pan', priceAmount: 20, category: 'kitchen', inventory: 2 });
  await api.addProduct({ name: 'Sun Hat', priceAmount: 12, category: 'Clothing', inventory: 0 });
  await api.addProduct({ name: 'Pen', priceAmount: 1 });
}
const rows = (page: import('@playwright/test').Page) => page.locator('ul > li p.font-medium');

test('the builder toolbar links to a separate products page and back', async ({ owner }) => {
  const { page, api } = owner;
  await seed(api);
  await openBuilder(page, 0);
  await expect(page.getByRole('link', { name: 'Products (4)' })).toBeVisible();
  await expect(page.getByLabel('Price Amount')).toHaveCount(0);
  await openProductManager(page);
  await expect(page).toHaveURL(/\/products$/);
  await page.getByRole('link', { name: 'Back to builder' }).click();
  await expect(page.getByRole('heading', { name: /^Editing:/ })).toBeVisible();
});

test('the products page loads straight from its address for a signed-in owner', async ({ owner }) => {
  const { page, api } = owner;
  await seed(api);
  await page.goto('/products');
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
});

test('search and filters narrow the list, report counts, and clear', async ({ owner }) => {
  const { page, api } = owner;
  await seed(api);
  await page.goto('/products');
  await expect(rows(page)).toHaveCount(4);

  await page.getByLabel('Search products').fill('tea');
  await expect(rows(page)).toHaveText(['Blue Mug']);
  await expect(page.getByText('Showing 1 of 4 products')).toBeVisible();
  await page.getByLabel('Search products').fill('');

  await page.getByLabel('Category filter').click();
  await page.getByRole('option', { name: 'Kitchen' }).click();
  await expect(rows(page)).toHaveText(['Blue Mug', 'Frying pan']);

  await page.getByLabel('Stock filter').click();
  await page.getByRole('option', { name: 'Low stock' }).click();
  await expect(rows(page)).toHaveText(['Frying pan']);

  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(rows(page)).toHaveCount(4);

  await page.getByRole('switch', { name: 'On sale only' }).click();
  await expect(rows(page)).toHaveText(['Blue Mug']);
  await page.getByLabel('Search products').fill('zzz');
  await expect(page.getByText('No products match your search or filters.')).toBeVisible();
});

test('the description is a multi-line field and a multi-line value round-trips', async ({ owner }) => {
  const { page, api } = owner;
  await page.goto('/products');
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  const description = page.getByLabel('Description');
  expect(await description.evaluate((el) => el.tagName)).toBe('TEXTAREA');
  await page.getByLabel('Name').fill('Teapot');
  await page.getByLabel('Price Amount').fill('20');
  await description.fill('A sturdy pot.\nSecond line of detail.');
  await page.getByRole('button', { name: 'Add Product', exact: true }).click();
  await expect(rows(page)).toHaveText(['Teapot']);
  const [product] = (await (await api.request.get('/api/store/products', { params: { publicKey: owner.publicKey } })).json()).products;
  expect(product.description).toBe('A sturdy pot.\nSecond line of detail.');
});

test('the page has no accessibility violations in light and dark, with the edit form open', async ({ owner }) => {
  const { page, api } = owner;
  await seed(api);
  await page.goto('/products');
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole('button', { name: 'Edit Blue Mug' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `axe (${scheme})`).toEqual([]);
  }
});

test('the layout fits the screen: list beside the form when wide, stacked when narrow, never overflowing', async ({ owner }) => {
  const { page, api } = owner;
  await seed(api);
  await page.goto('/products');
  await expect(rows(page)).toHaveCount(4);
  const viewport = page.viewportSize()!;
  const list = (await page.getByRole('region', { name: 'Product list' }).boundingBox())!;
  const form = (await page.getByRole('form', { name: 'Add a product' }).boundingBox())!;
  if (viewport.width >= 1024) expect(form.x).toBeGreaterThan(list.x + list.width - 2);
  else expect(form.y).toBeGreaterThan(list.y + list.height - 2);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

bare('without a signed-in wallet the page asks to connect and shows no products', async ({ page }) => {
  await page.goto('/products');
  await bareExpect(page.getByText('Connect your wallet to manage your products.')).toBeVisible();
  await bareExpect(page.getByLabel('Name')).toHaveCount(0);
});
