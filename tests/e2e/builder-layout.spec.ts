import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { StoreComponent } from '../../src/types/store';
import { canvasCell, canvasGrid, canvasTitles, clickEdit, hero, isDesktop, openBuilder, ordered, textBlock, titlesOf } from './helpers/blocks';
import { dragWithMouse, noHorizontalOverflow, rectOf } from './helpers/layout';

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
const toolbarRow = (page: Page) => page.getByRole('heading', { name: /^Editing:/ }).locator('..');

test('at xl the library overlays the full-width canvas and there is no right pane', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const left = await rectOf(library(page));
  const canvas = await rectOf(canvasGrid(page));
  expect(await library(page).evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  expect(left.y).toBe(120);
  expect(canvas.x).toBeLessThan(left.x + left.width);
  // An 18rem pane with a 24 px gutter at the edge; the canvas keeps the rest of the width.
  expect(Math.round(left.width)).toBe(288);
  expect(Math.round(left.x)).toBe(24);
  expect(canvas.x + canvas.width).toBeGreaterThan(1280 * 0.9);
  expect(await noHorizontalOverflow(page)).toBe(true);
  expect(await library(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  await expect(page.locator('#builder-settings')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /settings panel/ })).toHaveCount(0);
});

test('Edit opens the block settings inline; typing keeps focus; Edit again closes them', async ({ owner }) => {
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

test('at xl the inline settings are not covered by the open library', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  const library_ = await rectOf(library(page));
  const panel = await rectOf(inlinePanel(page).getByLabel('Title', { exact: true }));
  expect(panel.x).toBeGreaterThanOrEqual(library_.x + library_.width);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  expect((await rectOf(inlinePanel(page).getByLabel('Title', { exact: true }))).x).toBeLessThan(library_.x + library_.width);
});

test('deleting the selected block closes its settings', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page)).toBeVisible();
  await canvasCell(page, 'Alpha').getByRole('button', { name: 'Remove component' }).click();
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
  await page.getByRole('navigation', { name: 'Pages being edited' }).getByRole('button', { name: 'About', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editing: About' })).toBeVisible();
  await expect(inlinePanel(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', /\/preview\/about$/);
});

test('the Editing row holds Start from template, Store settings, Products, Preview and Publish and fits the screen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const row = toolbarRow(page);
  for (const name of ['Start from template', 'Store settings', 'Publish']) {
    await expect(row.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(row.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', `/store/${publicKey}/preview`);
  await expect(row.getByRole('link', { name: 'Products (0)' })).toHaveAttribute('href', '/products');
  await expect(row.getByText(/Not published yet/)).toBeVisible();
  // Nothing in the row is clipped by the screen edge.
  const viewport = page.viewportSize()!;
  for (const control of await row.locator('a, button').all()) {
    const r = await rectOf(control);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('Store settings opens over the builder, switches tabs and returns focus to its button on Escape', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const trigger = page.getByRole('button', { name: 'Store settings', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Store settings' });
  await expect(dialog.getByRole('tab')).toHaveText(['Pages', 'Navigation', 'Theme', 'Dashboard']);
  await dialog.getByRole('tab', { name: 'Theme' }).click();
  await expect(dialog.getByRole('heading', { name: 'Store Theme' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('at 1920 px the canvas extends behind the floating library', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openBuilder(page, 1);
  const left = await rectOf(library(page));
  const canvas = await rectOf(toolbarRow(page));
  expect(Math.round(left.x)).toBe(24);
  expect(canvas.x).toBeLessThan(left.x + left.width);
  expect(canvas.width).toBeGreaterThan(1920 * 0.9);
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

test('clicking a block or a field inside it does not open settings; only Edit does', async ({ owner }) => {
  const { page, api } = owner;
  const form: StoreComponent = { id: 'f', position: 1, type: 'CONTACT_FORM', props: { heading: 'Contact Us', intro: '' } };
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), form]) });
  await openBuilder(page, 2);
  await canvasCell(page, 'Alpha').getByRole('heading', { name: 'Alpha' }).click();
  await canvasCell(page, 'Contact Us').locator('input, textarea').first().click();
  await expect(inlinePanel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'false');
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(inlinePanel(page)).toBeVisible();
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

  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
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

test('the floating library and its toggle stay reachable as the canvas scrolls', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered(Array.from({ length: 8 }, (_, i) => hero(`float-${i}`, `Section ${i + 1}`))) });
  await openBuilder(page, 8);
  const before = await rectOf(library(page));
  await page.evaluate(() => window.scrollTo(0, 900));
  expect((await rectOf(library(page))).y).toBe(before.y);
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeInViewport();
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(library(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(library(page)).toBeInViewport();
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the open library receives pointer input in front of the canvas beneath it', async ({ owner }, info) => {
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
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const after = await rectOf(canvasGrid(page));
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toBeVisible();
});
