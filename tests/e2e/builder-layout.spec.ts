import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { canvasCell, canvasGrid, canvasTitles, hero, isDesktop, openBuilder, ordered, textBlock, titlesOf } from './helpers/blocks';
import { dragWithMouse, noHorizontalOverflow, rectOf, sameRow } from './helpers/layout';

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
const settingsPane = (page: Page) => page.locator('#builder-settings');

test('at xl the library, canvas and settings pane sit side by side across the full width', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(settingsPane(page)).toBeVisible();
  const left = await rectOf(library(page));
  const canvas = await rectOf(canvasGrid(page));
  const right = await rectOf(settingsPane(page));
  expect(sameRow(left, canvas, 200)).toBe(true);
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(right.x);
  // 18rem and 22rem panes, a 24 px gutter at the edges.
  expect(Math.round(left.width)).toBe(288);
  expect(Math.round(right.width)).toBe(352);
  expect(Math.round(left.x)).toBe(24);
  expect(Math.round(1280 - (right.x + right.width))).toBe(24);
  expect(await noHorizontalOverflow(page)).toBe(true);
  // The left pane is the library only; the store sections are on the right.
  expect(await library(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  for (const name of ['Publish', 'Pages', 'Navigation', 'Dashboard', 'Store Theme', 'Manage Products']) {
    await expect(settingsPane(page).getByRole('heading', { name, level: 3 })).toBeVisible();
  }
});

test('Edit opens the settings in the right pane with focus; typing keeps focus; Close returns to Edit', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  await edit.click();
  const header = settingsPane(page).getByRole('heading', { name: 'Hero block settings' });
  await expect(header).toBeFocused();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products' })).toBeHidden();
  await expect(page.locator('[data-block-panel]')).toHaveCount(0);
  const title = settingsPane(page).getByLabel('Title', { exact: true });
  await title.click();
  await title.press('End');
  await title.pressSequentially(' Beta');
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Alpha Beta');
  await expect(canvasTitles(page)).toHaveText(['Alpha Beta']);
  await settingsPane(page).getByRole('button', { name: 'Close' }).click();
  await expect(edit).toBeFocused();
  await expect(header).toBeHidden();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products' })).toBeVisible();
});

test('hiding the settings pane widens the canvas, cannot be tabbed into, and is remembered apart from the sidebar', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const before = await rectOf(canvasGrid(page));
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  await expect(settingsPane(page)).toBeHidden();
  await expect(library(page)).toBeVisible();
  const after = await rectOf(canvasGrid(page));
  expect(after.width).toBeGreaterThan(before.width + 300);
  const toggle = page.getByRole('button', { name: 'Show settings panel' });
  await toggle.focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#builder-settings'))).toBe(false);
  }
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show settings panel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await expect(settingsPane(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show settings panel' }).click();
  await expect(settingsPane(page)).toBeVisible();
});

test('a library item dragged onto the canvas lands there while the right pane shows settings, and after the library is reopened', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'Palette drags are a desktop pointer interaction; the mobile project emulates touch.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([textBlock('a', 'Text Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  await page.getByRole('button', { name: 'Edit text block 1' }).click();
  await expect(settingsPane(page).getByRole('heading', { name: 'Text block 1 settings' })).toBeVisible();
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
  await expect(settingsPane(page).getByRole('heading', { name: 'Hero block settings' })).toBeVisible();

  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await settingsPane(page).getByRole('button', { name: 'Close' }).click();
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

test('resizing across xl with a block selected moves its settings inline and back, keeping the edit', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Edit hero block' }).click();
  await settingsPane(page).getByLabel('Title', { exact: true }).fill('Alpha Edited');
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(settingsPane(page)).toHaveCount(0);
  const inline = page.locator('[data-block-panel]');
  await expect(inline.getByLabel('Title', { exact: true })).toHaveValue('Alpha Edited');
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toHaveAttribute('aria-expanded', 'true');
  // Below xl the sidebar holds the store sections again, the library last.
  const headings = await library(page).locator('h3').allTextContents();
  expect(headings.slice(-2)).toEqual(['Manage Products', 'Add Component']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('[data-block-panel]')).toHaveCount(0);
  await expect(settingsPane(page).getByLabel('Title', { exact: true })).toHaveValue('Alpha Edited');
  await expect(canvasTitles(page)).toHaveText(['Alpha Edited']);
});

test('on a phone there is no settings pane and settings open inline', async ({ owner }, info) => {
  test.skip(isDesktop(info), 'Covers the narrow layout; the desktop project runs at xl.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(settingsPane(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /settings panel/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit hero block' }).click();
  await expect(page.locator('[data-block-panel]').getByLabel('Title', { exact: true })).toHaveValue('Alpha');
});
