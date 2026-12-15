import { openBuilderStoreMenu } from './helpers/builder';
import { reviewShot } from './helpers/review-shots';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { StoreComponent } from '../../src/types/store';
import { canvasCell, canvasGrid, canvasTitles, clickEdit, hero, isDesktop, openBuilder, ordered, textBlock, titlesOf } from './helpers/blocks';
import { dragWithMouse, noHorizontalOverflow, rectOf } from './helpers/layout';
import { storefrontUrl } from './helpers/store';

const WIDE_ONLY = 'The three-pane layout starts at the xl breakpoint (1280 px); the mobile project is a phone.';

const library = (page: Page) => page.locator('#builder-sidebar');

// dnd-kit auto-scrolls the window while the pointer is in the outer 20% of the viewport, so the
// drags here start and end in the middle band, as in tests/e2e/dragging.spec.ts.
async function bringIntoMiddleBand(page: Page, ...els: Locator[]): Promise<void> {
  await canvasGrid(page).evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 170));
  const height = await page.evaluate(() => window.innerHeight);
  for (const el of els) {
    await el.scrollIntoViewIfNeeded();
    const r = await rectOf(el);
    expect(r.y + r.height / 2).toBeGreaterThan(height * 0.2);
    expect(r.y + r.height / 2).toBeLessThan(height * 0.8);
  }
}
const inlinePanel = (page: Page) => page.locator('[data-block-panel]');
const toolbarRow = (page: Page) => page.getByRole('region', { name: 'Builder controls' });

test('at xl the library sits beside the canvas and the inspector waits for a selection', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const left = await rectOf(library(page));
  const canvas = await rectOf(canvasGrid(page));
  expect(await library(page).evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  expect(canvas.x).toBeGreaterThanOrEqual(left.x + left.width);
  expect(Math.round(left.width)).toBe(272);
  expect(canvas.x + canvas.width).toBeGreaterThan(1280 * 0.9);
  expect(await noHorizontalOverflow(page)).toBe(true);
  expect(await library(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  await expect(page.locator('#builder-settings')).toBeHidden();
  await expect(page.getByRole('button', { name: /settings panel/ })).toHaveCount(0);
});

test('Edit opens block settings; typing keeps focus; Edit again closes them', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  await clickEdit(page, edit);
  await expect(inlinePanel(page)).toBeVisible();
  const title = inlinePanel(page).getByLabel('Title', { exact: true });
  await title.click();
  await title.press('End');
  await title.pressSequentially(' Beta');
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Alpha Beta');
  await expect(canvasTitles(page)).toHaveText(['Alpha Beta']);
  await edit.click();
  await expect(inlinePanel(page)).toHaveCount(0);
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
});

test('at xl selected block settings open to the right of the canvas', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  const canvas = await rectOf(canvasGrid(page));
  const right = page.getByRole('complementary', { name: 'Block inspector' });
  const panel = right.getByLabel('Title', { exact: true });
  expect((await rectOf(panel)).x).toBeGreaterThan(canvas.x + canvas.width);
  await page.getByRole('button', { name: 'Hide Blocks' }).click();
  await expect(panel).toHaveValue('Alpha');
});

test('deleting the selected block closes its settings', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page)).toBeVisible();
  await canvasCell(page, 'Alpha').getByRole('button', { name: /Remove hero block/ }).click();
  await expect(canvasTitles(page)).toHaveText(['Text Beta']);
  await expect(inlinePanel(page)).toHaveCount(0);
});

test('switching page clears the selection', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({
    components: ordered([hero('a', 'Alpha')]),
    pages: [{ id: 'p-about', title: 'About', slug: 'about', components: ordered([textBlock('t', 'About text')]) }],
  });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page)).toBeVisible();
  await page.getByLabel('Editing page').selectOption({ label: 'About' });
  await expect(page.getByRole('heading', { name: 'Editing: About' })).toBeVisible();
  await expect(inlinePanel(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', /\/preview\/about$/);
});

test('the compact toolbar keeps publishing visible and groups secondary actions in Store', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const row = toolbarRow(page);
  await expect(row.getByRole('navigation', { name: 'Store operations' })).toBeHidden();
  await openBuilderStoreMenu(page);
  const design = row.getByRole('group', { name: 'Store design' });
  for (const name of ['Manage pages', 'Store navigation', 'Store settings', 'Start from template']) {
    await expect(design.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const publishing = row.getByRole('group', { name: 'Publish' });
  await expect(publishing.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', `${await storefrontUrl(api)}/preview`);
  await expect(publishing.getByRole('button', { name: 'Publish' })).toBeVisible();
  await expect(row.getByRole('navigation', { name: 'Store operations' }).getByRole('link', { name: 'Products (0)' })).toHaveAttribute('href', '/products');
  await expect(row.getByText(/Not published yet/)).toBeVisible();
  // Nothing in the row is clipped by the screen edge. Only shown controls count: the store switcher keeps
  // its phone Select (or, on phones, its desktop list) in the DOM, hidden.
  const viewport = page.viewportSize()!;
  for (const control of await row.locator('a:visible, button:visible').all()) {
    const r = await rectOf(control);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('pages and storefront navigation open directly and return focus to their shortcut', async ({ owner }) => {
  const { page, api } = owner;
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, 'randomUUID', { value: undefined });
  });
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await openBuilderStoreMenu(page);
  for (const [label, tab] of [['Manage pages', 'Pages'], ['Store navigation', 'Navigation']]) {
    const shortcut = page.getByRole('button', { name: label, exact: true });
    await shortcut.click();
    const dialog = page.getByRole('dialog', { name: 'Store settings' });
    await expect(dialog.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(shortcut).toBeFocused();
  }
  await page.getByRole('button', { name: 'Manage pages' }).click();
  const pages = page.getByRole('dialog', { name: 'Store settings' });
  await pages.getByLabel('New page title').fill('About');
  await pages.getByRole('button', { name: 'Add page' }).click();
  await pages.getByRole('button', { name: 'Edit selected page' }).click();
  await expect(page.getByRole('heading', { name: 'Editing: About' })).toBeFocused();
  await expect(page.locator('[data-builder-store-menu]')).not.toHaveAttribute('open');
  await expect.poll(async () => (await api.readDraft()).pages.map((page) => page.title)).toEqual(['About']);
});

test('the wallet controls stay clickable above the editor toolbar', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const wallet = page.getByRole('banner').locator('button[aria-haspopup="menu"]');
  await openBuilderStoreMenu(page);
  await wallet.click();
  await expect(page.locator('[data-builder-store-menu]')).not.toHaveAttribute('open');
  const options = page.getByRole('menu', { name: 'Account' });
  for (const name of ['Copy address', 'Account settings', 'Sign out', 'Switch wallet']) {
    await options.getByRole('menuitem', { name, exact: true }).click({ trial: true });
  }
  await options.getByRole('menuitem', { name: 'Copy address' }).click();
  await expect(wallet).toBeFocused();
  await expect(options).toBeHidden();
});

test('the Store disclosure closes with Escape or a click outside', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const menu = page.locator('[data-builder-store-menu]');
  const trigger = menu.locator('summary');
  const shortcut = menu.getByRole('button', { name: 'Manage pages' });
  await trigger.press('Enter');
  await page.keyboard.press('Tab');
  await expect(shortcut).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(shortcut).toBeHidden();
  await trigger.click();
  await expect(shortcut).toBeVisible();
  await page.locator('button[aria-controls="builder-sidebar"]:visible').click();
  await expect(shortcut).toBeHidden();
});

test('jumping to a block and adding a block each focus the right settings', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), hero('b', 'Beta')]) });
  await openBuilder(page, 2);
  await library(page).getByRole('button', { name: 'Outline', exact: true }).click();
  await library(page).getByRole('button', { name: /hero block 2 — Beta/ }).click();
  await expect(page.getByRole('heading', { name: 'hero block 2 — Beta' })).toBeFocused();
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Beta');
  await reviewShot(page, 'editor outline and block inspector');
  await library(page).getByRole('button', { name: 'Library', exact: true }).click();
  await library(page).getByRole('button', { name: 'Add Text Block' }).click();
  await expect(inlinePanel(page).getByRole('heading', { level: 3 })).toBeFocused();
  await expect(inlinePanel(page).getByLabel('Heading', { exact: true })).toBeVisible();
});

test('Store settings opens over the builder, switches tabs and returns focus to its button on Escape', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await openBuilderStoreMenu(page);
  const trigger = page.getByRole('button', { name: 'Store settings', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Store settings' });
  await expect(dialog.getByRole('tab')).toHaveText(['Pages', 'Navigation', 'Identity', 'Storefront', 'Sign-in', 'Dashboard']);
  await dialog.getByRole('tab', { name: 'Identity' }).click();
  await expect(dialog.getByRole('heading', { name: 'Store Theme' })).toBeVisible();
  const typography = dialog.getByRole('combobox', { name: 'Typography' });
  await typography.click();
  await page.getByRole('option', { name: 'Roboto', exact: true }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(typography).toBeFocused();
  await expect.poll(async () => (await api.readDraft()).theme.fontFamily).toBe('Roboto');
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('at 1920 px the library has space beside the canvas', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openBuilder(page, 1);
  const left = await rectOf(library(page));
  const canvas = await rectOf(canvasGrid(page));
  expect(canvas.x).toBeGreaterThanOrEqual(left.x + left.width);
  expect(canvas.width).toBeGreaterThan(1920 * 0.7);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('library descriptions remain readable without clipping in the narrow pane', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page } = owner;
  await openBuilder(page, 0);
  const found = await library(page).locator('[data-library-item] > p').evaluateAll((els) =>
    els.map((el) => ({ clipped: el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth })),
  );
  expect(found).toHaveLength(16);
  for (const description of found) expect(description.clipped).toBe(false);
});

test('block names fit on one line with the drag and Add controls', async ({ owner }, info) => {
  const { page } = owner;
  await page.setViewportSize({ width: isDesktop(info) ? 1024 : 320, height: 740 });
  await openBuilder(page, 0);
  const names = await library(page).locator('[data-library-name]').evaluateAll((elements) =>
    elements.map((el) => ({ name: el.textContent, fits: el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight) && el.scrollWidth <= el.clientWidth })),
  );
  expect(names).toHaveLength(16);
  expect(names.filter((entry) => !entry.fits)).toEqual([]);
});

test('at 1920x1080 every Add button is inside the library pane once scrolled to', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page } = owner;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openBuilder(page, 0);
  // The library grows with every block type, so the pane scrolls on its own; the page does not.
  for (const name of ['Hero', 'Button', 'Notice Banner', 'Promo Rail', 'Product Grid', 'Product Row', 'Text Block', 'Feature Strip', 'FAQ', 'Testimonials', 'Image', 'Image Gallery', 'Contact Form', 'Newsletter', 'Divider', 'Footer']) {
    const button = library(page).getByRole('button', { name: `Add ${name}`, exact: true });
    await button.scrollIntoViewIfNeeded();
    const pane = await rectOf(library(page));
    const add = await rectOf(button);
    expect(add.y).toBeGreaterThanOrEqual(pane.y);
    expect(add.y + add.height).toBeLessThanOrEqual(pane.y + pane.height);
    expect(add.x + add.width).toBeLessThanOrEqual(pane.x + pane.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('clicking a block selects it and clicking a field in another block leaves selection alone', async ({ owner }) => {
  const { page, api } = owner;
  const form: StoreComponent = { id: 'f', position: 1, type: 'CONTACT_FORM', props: { heading: 'Contact Us', intro: '' } };
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), form]) });
  await openBuilder(page, 2);
  await canvasCell(page, 'Alpha').getByRole('heading', { name: 'Alpha' }).click();
  await canvasCell(page, 'Contact Us').locator('input, textarea').first().click();
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha');
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'true');
  // Another block's Edit moves the panel there; only one is open at a time.
  await clickEdit(page, page.getByRole('button', { name: 'Edit contact form block' }));
  await expect(inlinePanel(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'false');
});

test('a library item dragged onto the canvas lands there, becomes the open block, and a second drop works after the library is reopened', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'Palette drags are a desktop pointer interaction; the mobile project emulates touch.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([textBlock('a', 'Text Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  const grip = library(page).getByRole('button', { name: 'Drag Hero onto the canvas' });
  const beta = canvasCell(page, 'Text Beta');
  await bringIntoMiddleBand(page, grip, beta);
  await dragWithMouse(page, grip, beta, {
    steps: 20,
    beforeRelease: () => expect(beta.locator('[data-insert-marker]')).toBeVisible(),
  });
  const expected = ['Text Alpha', 'New Hero Title', 'Text Beta'];
  await expect(canvasTitles(page)).toHaveText(expected);
  await expect.poll(async () => titlesOf(await api.readDraft())).toEqual(expected);
  // The new block is the selected one now.
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'true');

  await page.getByRole('button', { name: 'Hide Blocks' }).click();
  await page.getByRole('button', { name: 'Show Blocks' }).click();
  await page.getByRole('button', { name: 'Edit hero block' }).click();
  const textGrip = library(page).getByRole('button', { name: 'Drag Text Block onto the canvas' });
  const alpha = canvasCell(page, 'Text Alpha');
  await bringIntoMiddleBand(page, textGrip, alpha);
  await dragWithMouse(page, textGrip, alpha, {
    steps: 20,
    beforeRelease: () => expect(alpha.locator('[data-insert-marker]')).toBeVisible(),
  });
  await expect(page.locator('[data-block-cell]')).toHaveCount(4);
  await expect.poll(async () => (await api.readDraft()).components.length).toBe(4);
});

test('resizing across xl keeps the open settings and the edit', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await inlinePanel(page).getByLabel('Title', { exact: true }).fill('Alpha Edited');
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha Edited');
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha Edited');
  await expect(canvasTitles(page)).toHaveText(['Alpha Edited']);
});

test('at 1024 px the sidebar holds only the library and settings open inline', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'Sets its own viewport; run once on the desktop project.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await page.setViewportSize({ width: 1024, height: 800 });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha');
  expect(await library(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('on a phone settings open inline and the sidebar holds only the library', async ({ owner }, info) => {
  test.skip(isDesktop(info), 'Covers the narrow layout; the desktop project runs at xl.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha');
  expect(await library(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('a phone owner can open Blocks, reorder by tapping and undo removal', async ({ owner }, info) => {
  test.skip(isDesktop(info), 'Uses the touch project.');
  const { page, api } = owner;
  await page.setViewportSize({ width: 320, height: 740 });
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1, { openBlocks: false });
  await expect(library(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeInViewport();
  await page.getByRole('button', { name: 'Blocks', exact: true }).tap();
  await library(page).getByRole('button', { name: 'Add Text Block' }).tap();
  await page.getByRole('button', { name: 'Hide blocks' }).tap();
  await page.getByRole('button', { name: 'Move up text block', exact: true }).tap();
  await expect.poll(async () => (await api.readDraft()).components.map((component) => component.type)).toEqual(['TEXT_BLOCK', 'HERO']);
  await page.getByRole('button', { name: 'Edit hero block', exact: true }).tap();
  await page.getByRole('button', { name: 'Remove hero block', exact: true }).tap();
  await expect(canvasCell(page, 'Alpha')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo removal' }).tap();
  await expect(canvasCell(page, 'Alpha')).toBeVisible();
  await expect.poll(async () => (await api.readDraft()).components.map((component) => component.type)).toEqual(['TEXT_BLOCK', 'HERO']);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the navigator and its toggle stay reachable as the canvas scrolls', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered(Array.from({ length: 8 }, (_, i) => hero(`float-${i}`, `Section ${i + 1}`))) });
  await openBuilder(page, 8);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect(library(page)).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Hide Blocks' })).toBeInViewport();
  await page.getByRole('button', { name: 'Hide Blocks' }).click();
  await expect(library(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show Blocks' }).click();
  await expect(library(page)).toBeInViewport();
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the open library receives pointer input beside the canvas', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('overlay', 'Behind the panels')]) });
  await openBuilder(page, 1);
  expect(await library(page).evaluate((panel) => {
    const rect = panel.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 32);
    return hit !== null && panel.contains(hit);
  })).toBe(true);
  const before = await rectOf(canvasGrid(page));
  await page.getByRole('button', { name: 'Hide Blocks' }).click();
  const after = await rectOf(canvasGrid(page));
  expect(after.x).toBeLessThan(before.x);
  expect(after.width).toBeGreaterThan(before.width);
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toBeVisible();
});
