import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder, ordered } from './helpers/blocks';
import { openProductManager } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';
import type { ProductGridProps, ProductRowProps, StoreComponent } from '../../src/types/store';
import { storefrontUrl } from './helpers/store';

const grid = (props: Partial<ProductGridProps> = {}): StoreComponent => ({
  id: 'grid1', position: 0, type: 'PRODUCT_GRID', props: { heading: 'Shop', showSearch: true, ...props },
});
const row = (props: Partial<ProductRowProps> = {}): StoreComponent => ({
  id: 'row1', position: 1, type: 'PRODUCT_ROW', props: { heading: 'Picks', source: 'all', productIds: [], limit: 12, showSeeAll: false, seeAllLabel: '', ...props },
});
/** Product names shown in the grid, in order. */
const gridNames = (page: Page): Promise<string[]> => page.locator('p[title]').allTextContents();

test('a rejected compare-at pair cannot be saved and leaves the product unchanged', async ({ owner }) => {
  const { api } = owner;
  const mug = await api.addProduct({ name: 'Mug', priceAmount: 10, compareAtPrice: 15 });
  for (const data of [{ compareAtPrice: 10 }, { compareAtPrice: 4 }, { priceAmount: 15 }, { priceAmount: 20 }]) {
    expect((await api.patchProduct(mug.id, data)).status()).toBe(400);
  }
  const ok = await api.patchProduct(mug.id, { priceAmount: 12 });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).product).toMatchObject({ priceAmount: 12, compareAtPrice: 15 });
  expect((await (await api.patchProduct(mug.id, { compareAtPrice: null })).json()).product.compareAtPrice).toBeNull();
});

test('a featured-only grid drops a product after its live update, without republishing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const star = await api.addProduct({ name: 'Star lamp', featured: true });
  await api.addProduct({ name: 'Plain chair' });
  await api.saveDraft({ components: ordered([grid({ source: 'featured' })]) });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  await expect.poll(() => gridNames(page)).toEqual(['Star lamp']);

  expect((await api.patchProduct(star.id, { featured: false })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText('No products in this collection.')).toBeVisible();
});

test('category, sort and limit shape the public grid; a missing category is empty, not everything', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.addProduct({ name: 'Cheap mug', priceAmount: 2, category: 'Mugs' });
  await api.addProduct({ name: 'Dear mug', priceAmount: 9, category: 'mugs' });
  await api.addProduct({ name: 'Mid mug', priceAmount: 5, category: ' MUGS ' });
  await api.addProduct({ name: 'Hat', priceAmount: 1, category: 'Hats' });
  await api.saveDraft({ components: ordered([grid({ source: 'category', category: 'Mugs', sort: 'price-desc', limit: 2 })]) });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect.poll(() => gridNames(page)).toEqual(['Dear mug', 'Mid mug']);

  await api.saveDraft({ components: ordered([grid({ source: 'category', category: 'Gone' })]) });
  await api.publish();
  await page.reload();
  await expect(page.getByText('No products in this collection.')).toBeVisible();
  await expect.poll(() => gridNames(page)).toEqual([]);
});

test('collection settings follow draft and publish, while product data is live', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.addProduct({ name: 'Alpha', priceAmount: 1 });
  const beta = await api.addProduct({ name: 'Beta', priceAmount: 2, featured: true });
  await api.saveDraft({ components: ordered([grid()]) });
  await api.publish();
  // Saved but unpublished: the draft changes, the public store does not.
  await api.saveDraft({ components: ordered([grid({ source: 'featured' })]) });
  const draft = (await api.readDraft()).components[0];
  expect(draft.type === 'PRODUCT_GRID' && draft.props.source).toBe('featured');
  const published = (await api.readPublic()).layout[0];
  expect(published.type === 'PRODUCT_GRID' && published.props.source).toBeUndefined();
  await page.goto(await storefrontUrl(api));
  await expect.poll(() => gridNames(page)).toEqual(['Alpha', 'Beta']);
  // A product edit is live immediately.
  expect((await api.patchProduct(beta.id, { name: 'Beta renamed' })).ok()).toBe(true);
  await page.reload();
  await expect.poll(() => gridNames(page)).toEqual(['Alpha', 'Beta renamed']);
  await api.publish();
  await page.reload();
  await expect.poll(() => gridNames(page)).toEqual(['Beta renamed']);
});

test('sale pricing agrees on the grid and the row, and a product without compare-at shows no sale', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.addProduct({ name: 'Discounted', priceAmount: 10, compareAtPrice: 14 });
  await api.addProduct({ name: 'Regular', priceAmount: 10 });
  await api.saveDraft({ components: ordered([grid(), row()]) });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('Sale', { exact: true })).toHaveCount(2);
  for (const scope of [page.locator('[data-row-card]').filter({ hasText: 'Discounted' }), page.locator('div').filter({ has: page.locator('p[title="Discounted"]') }).last()]) {
    await expect(scope.getByText('Was 14.00 XLM')).toHaveCount(1);
    await expect(scope.getByText('Now 10.00 XLM')).toHaveCount(1);
  }
  await expect(page.locator('[data-row-card]').filter({ hasText: 'Regular' }).getByText('Sale')).toHaveCount(0);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the Product Manager edits an existing product and the values survive a reload', async ({ owner }) => {
  const { page, api } = owner;
  await api.addProduct({ name: 'Teapot', priceAmount: 20 });
  await openBuilder(page, 0);
  await openProductManager(page);

  await page.getByRole('button', { name: 'Edit Teapot' }).click();
  await page.getByRole('textbox', { name: 'Category' }).fill('Kitchen');
  await page.getByLabel('Compare-at price').fill('20');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Compare-at price must be greater than the price')).toBeVisible();

  await page.getByLabel('Compare-at price').fill('25');
  await page.getByRole('switch', { name: 'Featured product' }).click();
  await expect(page.getByRole('switch', { name: 'Featured product' })).toBeChecked();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Add Product', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  await expect(page.getByText('Kitchen · Featured')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Teapot' }).click();
  await expect(page.getByRole('textbox', { name: 'Category' })).toHaveValue('Kitchen');
  await expect(page.getByLabel('Compare-at price')).toHaveValue('25');
  await expect(page.getByLabel('Inventory')).toHaveValue('10');
  await page.getByLabel('Compare-at price').fill('');
  await page.getByRole('textbox', { name: 'Category' }).fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Add Product', exact: true })).toBeVisible();
  const [product] = (await (await page.request.get(`/api/store/products?publicKey=${owner.publicKey}`)).json()).products;
  expect(product).toMatchObject({ category: null, compareAtPrice: null, featured: true, priceAmount: 20 });
});
