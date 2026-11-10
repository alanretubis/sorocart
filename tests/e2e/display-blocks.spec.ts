import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder } from './helpers/blocks';
import { storePage } from './helpers/builder';

const ABOUT = storePage('about-id', 'About us', 'about-us');

/** Opens a block's settings; a block just added from the palette may already have them open. */
async function openSettings(page: Page, name: string): Promise<void> {
  const edit = page.getByRole('button', { name: `Edit ${name} block` });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await edit.click();
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
}

test('a button and a divider can be added, edited, published and seen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ pages: [ABOUT] });
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Button' }).click();
  await openSettings(page, 'button');
  await page.getByLabel('Button label', { exact: true }).fill('Read about us');
  await page.getByRole('combobox', { name: 'Link' }).click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect
    .poll(async () => {
      const [first] = (await api.readDraft()).components;
      return first?.type === 'BUTTON' ? [first.props.label, first.props.link] : null;
    })
    .toEqual(['Read about us', { kind: 'page', pageId: 'about-id' }]);

  await page.getByRole('button', { name: 'Add Divider' }).click();
  await expect(page.getByRole('button', { name: 'Edit divider block' })).toBeVisible();
  await expect
    .poll(async () => (await api.readDraft()).components.map((c) => c.type))
    .toEqual(['BUTTON', 'DIVIDER']);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(`/store/${publicKey}`);
  const link = page.getByRole('link', { name: 'Read about us' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `/store/${publicKey}/about-us`);
  const rule = page.locator('hr[aria-hidden="true"]');
  await expect(rule).toHaveCount(1);
  // The rule is decorative: screen readers do not meet it.
  await expect(page.getByRole('separator')).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
