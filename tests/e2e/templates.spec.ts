import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { canvasCell, canvasTitles, hero, openBuilder, ordered } from './helpers/blocks';
import { navigationPanel, pageChips, pagesPanel, storeNav } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';

// The Marketplace template's Home hero (src/lib/templates.ts), stated here rather than imported.
const MARKETPLACE_HERO = 'Everything you need, delivered';

const editingHeading = (page: Page) => page.getByRole('heading', { name: /^Editing:/ });

/** The builder now shows the Marketplace store: its pages, header navigation and Home blocks. */
async function expectMarketplace(page: Page, api: StoreApi, publicKey: string): Promise<void> {
  await expect(editingHeading(page)).toHaveText('Editing: Home');
  await expect(editingHeading(page)).toBeFocused();
  await expect(page.getByText('Template applied')).toBeVisible();
  await expect(pagesPanel(page).getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(pageChips(page)).toHaveText(['Deals', 'Contact']);
  await expect(canvasTitles(page).first()).toHaveText(MARKETPLACE_HERO);
  await expect(navigationPanel(page).getByRole('radio', { name: 'Header with search' })).toBeChecked();

  await expect
    .poll(async () => {
      const d = await api.readDraft();
      return {
        blocks: d.components.length,
        pages: d.pages.map((p) => p.title),
        nav: d.navigation && { style: d.navigation.style, links: d.navigation.links.map((l) => l.label) },
      };
    })
    .toEqual({ blocks: 5, pages: ['Deals', 'Contact'], nav: { style: 'header', links: ['Home', 'Deals', 'Contact'] } });

  // The header is a storefront element, so it is checked on the draft preview.
  await page.goto(`/store/${publicKey}/preview`);
  await expect(page.getByRole('heading', { name: MARKETPLACE_HERO })).toBeVisible();
  await expect(storeNav(page)).toContainText('My Store');
  await expect(storeNav(page).getByRole('link')).toHaveText(['Home', 'Deals', 'Contact']);
  await storeNav(page).getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(`/store/${publicKey}/preview/contact`);
  await expect(page.getByRole('heading', { name: 'Contact us' })).toBeVisible();
}

test('an empty store offers a starting point with Marketplace chosen, and applying it builds the store', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await openBuilder(page, 0);
  const section = page.getByRole('region', { name: 'Choose a starting point' });
  await expect(section).toBeVisible();
  await expect(section.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
  await expect(section.getByRole('radio', { name: /^Blank/ })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Start from template' })).toHaveCount(0);

  await section.getByRole('button', { name: 'Apply' }).click();
  await expect(section).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start from template' })).toBeVisible();
  await expectMarketplace(page, api, publicKey);
});

test('a store with content asks before a template replaces it', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'My own hero')]) });
  await openBuilder(page, 1);
  await expect(page.getByRole('region', { name: 'Choose a starting point' })).toHaveCount(0);

  const trigger = page.getByRole('button', { name: 'Start from template' });
  const dialog = page.getByRole('alertdialog', { name: 'Replace your current store?' });

  // Cancel keeps everything, and focus goes back to the trigger.
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(canvasTitles(page)).toHaveText(['My own hero']);

  // Escape cancels the same way.
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(canvasTitles(page)).toHaveText(['My own hero']);
  const kept = await api.readDraft();
  expect(kept.pages).toEqual([]);
  expect(kept.components.map((c) => (c.type === 'HERO' ? c.props.title : c.type))).toEqual(['My own hero']);

  // Replace store swaps the whole draft.
  await trigger.click();
  await dialog.getByRole('button', { name: 'Replace store' }).click();
  await expect(dialog).toBeHidden();
  await expect(canvasCell(page, 'My own hero')).toHaveCount(0);
  await expectMarketplace(page, api, publicKey);
});

test('the navigation style options fit the editor without overflowing', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'My own hero')]) });
  await openBuilder(page, 1);
  const group = navigationPanel(page).getByRole('radiogroup', { name: 'Navigation style' });
  await expect(group).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  const fits = await group.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const labels = Array.from(el.querySelectorAll('label'));
    return {
      group: el.scrollWidth <= el.clientWidth,
      labels: labels.every((l) => {
        const r = l.getBoundingClientRect();
        return l.scrollWidth <= l.clientWidth && r.left >= box.left - 1 && r.right <= box.right + 1;
      }),
      count: labels.length,
    };
  });
  expect(fits).toEqual({ group: true, labels: true, count: 4 });
});
