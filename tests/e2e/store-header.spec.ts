import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { hero, openBuilder, ordered } from './helpers/blocks';
import { openStoreSettings } from './helpers/builder';
import type { StoreApi } from './helpers/store';

const HEADER_NAV = { style: 'header' as const, brand: 'Test brand', links: [] };

async function seedStore(api: StoreApi, pages: { id: string; title: string; slug: string; components: ReturnType<typeof ordered> }[] = []): Promise<void> {
  await api.addProduct({ name: 'Ceramic mug', priceAmount: 20 });
  await api.addProduct({ name: 'Steel bottle', priceAmount: 5 });
  await api.addProduct({ name: 'Mug warmer', priceAmount: 12 });
  await api.saveDraft({ components: ordered([hero('h', 'Home hero')]), pages, navigation: HEADER_NAV });
  await api.publish();
}

const search = async (page: Page, q: string, submit = true): Promise<void> => {
  const form = page.getByRole('search');
  await form.getByRole('searchbox', { name: 'Search products' }).fill(q);
  if (submit) await page.getByRole('searchbox', { name: 'Search products' }).press('Enter');
};

const cardNames = (page: Page) => page.locator('p[title]');

test('searching from the header shows matching products', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  await search(page, 'mug');
  await expect(page).toHaveURL(`/store/${publicKey}/products?q=mug`);
  await expect(cardNames(page)).toHaveCount(2);
  expect(await cardNames(page).allTextContents()).toEqual(expect.arrayContaining(['Ceramic mug', 'Mug warmer']));
  await expect(page.getByRole('status')).toHaveText('2 results for “mug”');
  await expect(page.getByText('Steel bottle')).toHaveCount(0);
});

test('searching from the preview stays in the preview', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}/preview`);
  await search(page, 'mug');
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}/preview/products\\?q=mug$`));
  await expect(cardNames(page)).toHaveCount(2);
  expect(await cardNames(page).allTextContents()).toEqual(expect.arrayContaining(['Ceramic mug', 'Mug warmer']));
});

test('sorting by price reorders the results', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}/products?q=mug`);
  await expect(cardNames(page)).toHaveCount(2);
  await page.getByLabel('Sort by').selectOption('price-asc');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/sort=price-asc/);
  await expect(cardNames(page)).toHaveText(['Mug warmer', 'Ceramic mug']);
});

test('an empty search lists every product', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  await search(page, '');
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}/products\\?q=$`));
  await expect(page.getByRole('heading', { name: 'All products' })).toBeVisible();
  await expect(cardNames(page)).toHaveCount(3);
});

test('a search with markup shows it as text and runs nothing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const q = '<img src=x onerror=window.__pwned=1>';
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  await search(page, q);
  await expect(page.getByText(`No products match “${q}”.`)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
});

test('a very long query is cut to 100 characters', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  const box = page.getByRole('searchbox', { name: 'Search products' });
  await box.pressSequentially('a'.repeat(150));
  await expect(box).toHaveValue('a'.repeat(100));
  await box.press('Enter');
  await expect(page.getByRole('status')).toHaveText(`0 results for “${'a'.repeat(100)}”`);
  // A hand-made address is cut by the server side too.
  await page.goto(`/store/${publicKey}/products?q=${'b'.repeat(150)}`);
  await expect(page.getByRole('status')).toHaveText(`0 results for “${'b'.repeat(100)}”`);
});

test('an owner page called products still wins', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api, [{ id: 'pp', title: 'Products', slug: 'products', components: ordered([hero('ph', 'Owner products hero')]) }]);
  await page.goto(`/store/${publicKey}/products`);
  await expect(page.getByRole('heading', { name: 'Owner products hero' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All products' })).toHaveCount(0);
});

test('the search form is usable at any width without horizontal scroll', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  await expect(page.getByRole('search')).toBeVisible();
  await search(page, 'bottle');
  await expect(cardNames(page)).toHaveText(['Steel bottle']);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the search box shows a visible hint', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`/store/${publicKey}`);
  const box = page.getByRole('searchbox', { name: 'Search products' });
  await expect(box).toHaveAttribute('placeholder', 'Search products');
  await expect(box).toBeVisible();
});

test('the builder warns when a "products" page takes over the header search', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({
    components: ordered([hero('h', 'Home hero')]),
    pages: [{ id: 'pp', title: 'Our products', slug: 'products', components: [] }],
    navigation: HEADER_NAV,
  });
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Navigation');
  const note = page.getByRole('note').filter({ hasText: 'Our products' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('opens that page instead of the search results');
  // Switching to the navbar style removes the warning.
  await page.getByRole('radiogroup', { name: 'Navigation style' }).getByText('Navbar', { exact: true }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Our products' })).toHaveCount(0);
});
