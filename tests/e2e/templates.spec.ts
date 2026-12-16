import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { canvasCell, canvasTitles, hero, openBuilder, ordered } from './helpers/blocks';
import { closeStoreSettings, navbar, navigationPanel, openBuilderStoreMenu, openStoreSettings, pageLink, pagesPanel, pageTitles, storeNav } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';
import { storefrontUrl } from './helpers/store';

// The Marketplace template's Home hero (src/lib/templates.ts), stated here rather than imported.
const MARKETPLACE_HERO = 'Everything you need, delivered';

const editingHeading = (page: Page) => page.getByRole('heading', { name: /^Editing:/ });

const categoryChips = (scope: Locator) => scope.getByRole('group', { name: 'Template category' });

/** The chip that is pressed, by its text; exactly one is. */
async function pressedChips(scope: Locator): Promise<string[]> {
  return categoryChips(scope).locator('button[aria-pressed="true"]').allTextContents();
}

/** The page never scrolls sideways, and no card spills out of the picker. */
async function expectPickerFits(page: Page, picker: Locator): Promise<void> {
  expect(await noHorizontalOverflow(page)).toBe(true);
  const fits = await picker.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const cards = Array.from(el.querySelectorAll('[data-template-card]'));
    return {
      inside: cards.every((c) => {
        const r = c.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1;
      }),
      count: cards.length,
    };
  });
  expect(fits.inside).toBe(true);
  expect(fits.count).toBeGreaterThan(0);
}

/** The builder now shows the Marketplace store: its pages, header navigation and Home blocks. */
async function expectMarketplace(page: Page, api: StoreApi, publicKey: string): Promise<void> {
  await expect(editingHeading(page)).toHaveText('Editing: Home');
  await expect(editingHeading(page)).toBeFocused();
  await expect(page.getByText('Template applied')).toBeVisible();
  await openBuilderStoreMenu(page);
  await expect(page.getByRole('button', { name: 'Start from template' })).toBeVisible();
  await openStoreSettings(page, 'Pages');
  await expect(pagesPanel(page).getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(pageTitles(page)).toHaveText(['Deals', 'Contact']);
  await expect(canvasTitles(page).first()).toHaveText(MARKETPLACE_HERO);
  await openStoreSettings(page, 'Navigation');
  await expect(navigationPanel(page).getByRole('radio', { name: 'Header with search' })).toBeChecked();
  await closeStoreSettings(page);

  await expect
    .poll(async () => {
      const d = await api.readDraft();
      return {
        blocks: d.components.length,
        pages: d.pages.map((p) => p.title),
        nav: d.navigation && { style: d.navigation.style, links: d.navigation.links.map((l) => l.label) },
      };
    })
    .toEqual({ blocks: 7, pages: ['Deals', 'Contact'], nav: { style: 'header', links: ['Home', 'Deals', 'Contact'] } });

  // The header is a storefront element, so it is checked on the draft preview.
  await page.goto(`${await storefrontUrl(api)}/preview`);
  await expect(page.getByRole('heading', { name: MARKETPLACE_HERO })).toBeVisible();
  await expect(storeNav(page)).toContainText('My Store');
  await expect(storeNav(page).getByRole('listitem').getByRole('link')).toHaveText(['Home', 'Deals', 'Contact']);
  await storeNav(page).getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/preview/contact`);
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
  await expectMarketplace(page, api, publicKey);
});

test('a store with content asks before a template replaces it', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'My own hero')]) });
  await openBuilder(page, 1);
  await expect(page.getByRole('region', { name: 'Choose a starting point' })).toHaveCount(0);

  await openBuilderStoreMenu(page);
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
  await openStoreSettings(page, 'Navigation');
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

test('navigation link actions fit and work on a 320 px phone', async ({ owner }) => {
  const { page, api } = owner;
  await page.setViewportSize({ width: 320, height: 667 });
  await api.saveDraft({ navigation: navbar([pageLink('a', 'First', 'home'), pageLink('b', 'Second', 'home')]) });
  await openBuilder(page, 0);
  const dialog = await openStoreSettings(page, 'Navigation');
  const move = dialog.getByRole('button', { name: 'Move Second up' });
  await move.scrollIntoViewIfNeeded();
  await expect(move).toBeInViewport();
  await expect(dialog.getByRole('button', { name: 'Remove Second' })).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await move.click();
  await expect.poll(async () => (await api.readDraft()).navigation?.links.map((link) => link.label)).toEqual(['Second', 'First']);
});

test('replacing a draft with customized navigation and no blocks still requires confirmation', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ navigation: navbar([pageLink('a', 'My home', 'home')]) });
  await openBuilder(page, 0);
  await expect(page.getByRole('region', { name: 'Choose a starting point' })).toHaveCount(0);
  await openBuilderStoreMenu(page);
  await page.getByRole('button', { name: 'Start from template' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Replace your current store?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect((await api.readDraft()).navigation?.links.map((link) => link.label)).toEqual(['My home']);
});

test('category chips filter the template cards and the count is announced', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await openBuilder(page, 0);
  const section = page.getByRole('region', { name: 'Choose a starting point' });
  const status = section.getByRole('status');
  await expect(categoryChips(section).getByRole('button')).toHaveText(['All', 'General', 'Fashion', 'Beauty', 'Sports']);
  expect(await pressedChips(section)).toEqual(['All']);
  await expect(section.getByRole('radio')).toHaveCount(6);
  await expect(status).toHaveText('6 templates');
  // The Marketplace card shows its bundled thumbnail, and it loads.
  const thumb = section.locator('[data-template-card]').filter({ hasText: 'Marketplace' }).locator('img');
  await expect(thumb).toHaveAttribute('alt', '');
  // It loads lazily, so bring it on screen first (the picker sits below the fold on a phone).
  await thumb.scrollIntoViewIfNeeded();
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // General holds the Marketplace and Retail; Blank belongs to no category.
  await categoryChips(section).getByRole('button', { name: 'General' }).click();
  expect(await pressedChips(section)).toEqual(['General']);
  await expect(status).toHaveText('2 templates');
  await expect(section.getByRole('radio')).toHaveCount(2);
  await expect(section.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
  await expect(section.getByRole('radio', { name: /^Retail/ })).toBeVisible();

  // Fashion holds Clothing, which becomes the choice.
  await categoryChips(section).getByRole('button', { name: 'Fashion' }).click();
  await expect(status).toHaveText('1 template');
  await expect(section.getByRole('radio')).toHaveCount(1);
  await expect(section.getByRole('radio', { name: /^Clothing/ })).toBeChecked();
  await expect(section.getByText('Selected template Clothing')).toBeVisible();

  // Beauty holds Cosmetics and Sports holds Sports, each becoming the choice.
  await categoryChips(section).getByRole('button', { name: 'Beauty' }).click();
  await expect(status).toHaveText('1 template');
  await expect(section.getByRole('radio')).toHaveCount(1);
  await expect(section.getByRole('radio', { name: /^Cosmetics/ })).toBeChecked();
  await categoryChips(section).getByRole('button', { name: 'Sports' }).click();
  await expect(status).toHaveText('1 template');
  await expect(section.getByRole('radio')).toHaveCount(1);
  await expect(section.getByRole('radio', { name: /^Sports/ })).toBeChecked();

  // Choosing Blank under All, then General, moves the choice to the card that is left.
  await categoryChips(section).getByRole('button', { name: 'All' }).click();
  await section.getByRole('radio', { name: /^Blank/ }).check();
  await categoryChips(section).getByRole('button', { name: 'General' }).click();
  await expect(section.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
  // The Marketplace carries sample products, and the store has none, so the box is offered and ticked.
  await expect(section.getByRole('checkbox', { name: 'Add sample products' })).toBeChecked();
  // The box says the samples are live at once, unlike the pages.
  await expect(section.getByRole('checkbox', { name: 'Add sample products' })).toHaveAccessibleDescription(
    'Sample products are added to your store straight away and show on a published store. Remove them any time in Manage Products.',
  );

  await section.getByRole('button', { name: 'Apply' }).click();
  await expect(section).toBeHidden();
  await expectMarketplace(page, api, publicKey);
});

test('the picker fits a phone width inline and inside the replace dialog', async ({ owner }) => {
  const { page, api } = owner;
  await page.setViewportSize({ width: 375, height: 667 });
  await openBuilder(page, 0);
  const section = page.getByRole('region', { name: 'Choose a starting point' });
  await expect(section.getByRole('radio', { name: /^Marketplace/ })).toBeVisible();
  await expectPickerFits(page, section);

  await api.saveDraft({ components: ordered([hero('h', 'My own hero')]) });
  await openBuilder(page, 1);
  await openBuilderStoreMenu(page);
  await page.getByRole('button', { name: 'Start from template' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Replace your current store?' });
  await expect(dialog).toBeVisible();
  await expectPickerFits(page, dialog);
  // The dialog fits the screen and its action stays in view while the cards scroll.
  const box = await dialog.boundingBox();
  if (!box) throw new Error('dialog not visible');
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(667 + 1);
  const replace = dialog.getByRole('button', { name: 'Replace store' });
  await expect(replace).toBeInViewport();
});
