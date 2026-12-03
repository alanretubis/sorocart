import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder, textBlock } from './helpers/blocks';
import { openProductManager } from './helpers/builder';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';

// The end-to-end "tick the box and the samples appear" flow is asserted in
// template-collection.spec.ts, for every template that carries samples.

const SAMPLES = ['Sample: Shirt', 'Sample: Socks', 'Sample: Hat'];
const OWNERS = ['Sampler kit', 'sample: lower-case mug'];

// The products API lists in no set order, so names are compared sorted.
const productNames = async (section: Locator): Promise<string[]> => (await section.locator('ul > li p.font-medium').allTextContents()).sort();

async function expectDialogAccessible(page: Page): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // Tailwind's dark variant follows the `dark` class (darkMode: 'class'), so set it as a11y.spec.ts does.
    await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
    const results = await new AxeBuilder({ page }).include('[role="alertdialog"]').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `axe (${scheme})`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
}

test('the Remove sample products button deletes only "Sample: " products and keeps the owner\'s', async ({ owner }) => {
  const { page, api } = owner;
  for (const name of [SAMPLES[0], OWNERS[0], SAMPLES[1], OWNERS[1], SAMPLES[2]]) await api.addProduct({ name });
  await openBuilder(page, 0);
  const section = await openProductManager(page);
  await expect(section.getByText(SAMPLES[2])).toBeVisible();

  const remove = section.getByRole('button', { name: 'Remove sample products' });
  await remove.scrollIntoViewIfNeeded();
  await remove.click();
  const dialog = page.getByRole('alertdialog', { name: 'Remove 3 sample products?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Only products whose names start with "Sample: " are deleted.');
  expect(await noHorizontalOverflow(page)).toBe(true);
  await expectDialogAccessible(page);

  await dialog.getByRole('button', { name: 'Remove 3 sample products' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Removed 3 sample products')).toBeVisible();
  await expect.poll(() => productNames(section)).toEqual(OWNERS);
  await expect(remove).toHaveCount(0);
  await expect(section.getByRole('heading', { name: 'Product catalog' })).toBeFocused();

  // The server agrees: only the owner's products are left.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  await expect.poll(() => productNames(page.getByRole('main'))).toEqual(OWNERS);
});

// Applying a template saves the draft and adds the samples at the same time. On a brand-new store every one of
// these requests finds no store yet, and none may fail or overwrite the saved draft.
test('a new owner\'s first draft save and first products can arrive together', async ({ owner }) => {
  const { request, publicKey } = owner.api;
  const layout = [textBlock('t', 'Saved with the samples')];
  const responses = await Promise.all([
    request.post('/api/store/layout', { data: { publicKey, layout, theme: {} } }),
    ...SAMPLES.map((name) => request.post('/api/store/products', { data: { publicKey, name, priceAmount: 5, inventory: 1 } })),
  ]);
  expect(responses.map((r) => r.status())).toEqual([200, 201, 201, 201]);
  expect((await owner.api.readDraft()).components).toHaveLength(1);
  const { products } = await (await request.get('/api/store/products', { params: { publicKey } })).json() as { products: { name: string }[] };
  expect(products.map((p) => p.name).sort()).toEqual([...SAMPLES].sort());
});
