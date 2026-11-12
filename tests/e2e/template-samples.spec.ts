import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder } from './helpers/blocks';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';

// The end-to-end "tick the box and the samples appear" flow is asserted in
// template-collection.spec.ts, for every template that carries samples.

const SAMPLES = ['Sample: Shirt', 'Sample: Socks', 'Sample: Hat'];
const OWNERS = ['Sampler kit', 'sample: lower-case mug'];

/** The Manage Products card, wherever the layout puts it. */
const productsSection = (page: Page): Locator =>
  page.locator('div', { has: page.getByRole('heading', { name: 'Manage Products', level: 3 }) }).filter({ has: page.getByRole('button', { name: 'Add Product' }) }).last();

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
  const section = productsSection(page);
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
  await expect(section.getByRole('heading', { name: 'Manage Products' })).toBeFocused();

  // The server agrees: only the owner's products are left.
  await page.reload();
  await page.getByRole('heading', { name: /^Editing:/ }).waitFor();
  await expect.poll(() => productNames(productsSection(page))).toEqual(OWNERS);
});
