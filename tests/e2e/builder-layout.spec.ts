import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { StoreComponent } from '../../src/types/store';
import { canvasCell, canvasCells, canvasGrid, canvasTitles, clickEdit, hero, isDesktop, openBuilder, ordered, textBlock, titlesOf } from './helpers/blocks';
import { contrastRatio, dragWithMouse, noHorizontalOverflow, rectOf } from './helpers/layout';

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
const settingsToggle = (page: Page) => page.getByRole('button', { name: 'Hide settings panel', exact: true });

async function expectVisibleUnobscuredFocus(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  expect(await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit !== null && (hit === element || element.contains(hit));
  })).toBe(true);
}

test('at xl the sidebars overlay the full-width canvas', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(settingsPane(page)).toBeVisible();
  const left = await rectOf(library(page));
  const canvas = await rectOf(canvasGrid(page));
  const right = await rectOf(settingsPane(page));
  expect(await library(page).evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  expect(await settingsPane(page).evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
  expect(left.y).toBe(120);
  expect(right.y).toBe(120);
  expect(canvas.x).toBeLessThan(left.x + left.width);
  expect(canvas.x + canvas.width).toBeGreaterThan(right.x);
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

test('Edit opens the settings in the right pane with focus; typing keeps focus; Close returns to the visible pane toggle', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  await clickEdit(page, edit);
  const header = settingsPane(page).getByRole('heading', { name: 'Hero block settings' });
  await expect(header).toBeFocused();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products' })).toBeHidden();
  // Publish stays pinned above the settings.
  const publish = settingsPane(page).getByRole('button', { name: 'Publish', exact: true });
  await expect(publish).toBeVisible();
  expect((await rectOf(publish)).y).toBeLessThan((await rectOf(header)).y);
  await expect(page.locator('[data-block-panel]')).toHaveCount(0);
  const title = settingsPane(page).getByLabel('Title', { exact: true });
  await title.click();
  await title.press('End');
  await title.pressSequentially(' Beta');
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Alpha Beta');
  await expect(canvasTitles(page)).toHaveText(['Alpha Beta']);
  await settingsPane(page).getByRole('button', { name: 'Close' }).click();
  await expectVisibleUnobscuredFocus(page, settingsToggle(page));
  await expect(header).toBeHidden();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products' })).toBeVisible();
});

test('hiding the settings overlay preserves canvas width, removes its tab stops, and remembers its preference', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const before = await rectOf(canvasGrid(page));
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  await expect(settingsPane(page)).toBeHidden();
  await expect(library(page)).toBeVisible();
  const after = await rectOf(canvasGrid(page));
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(after.x).toBeCloseTo(before.x, 0);
  // Hidden for real: the attribute is set, and walking backwards from the end of the page
  // (Shift+Tab, where the pane sits last in the DOM) never lands inside it.
  await expect(settingsPane(page)).toHaveAttribute('hidden', '');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#builder-settings'))).toBe(false);
  }
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show settings panel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await expect(settingsPane(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show settings panel' }).click();
  await expect(settingsPane(page)).toBeVisible();
});

test('Escape from Image settings returns focus to a reachable pane toggle and restores the store sections', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  const image: StoreComponent = {
    id: 'focus-image',
    position: 0,
    type: 'IMAGE',
    props: { imageUrl: '/media/clothing/product-1.svg', alt: 'Focus regression image', caption: '', aspect: 'auto' },
  };
  await api.saveDraft({ components: [image] });
  await openBuilder(page, 1);
  const edit = page.getByRole('button', { name: 'Edit image block' });
  await clickEdit(page, edit);
  await settingsPane(page).getByLabel('Alt text', { exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(settingsPane(page).getByRole('heading', { name: 'Image block settings' })).toBeHidden();
  await expectVisibleUnobscuredFocus(page, settingsToggle(page));
  for (const name of ['Publish', 'Pages', 'Navigation', 'Dashboard', 'Store Theme', 'Manage Products']) {
    await expect(settingsPane(page).getByRole('heading', { name, level: 3 })).toBeVisible();
  }
});

test('Escape closes an open dropdown first; only a second Escape closes the settings', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  await clickEdit(page, edit);
  const heading = settingsPane(page).getByRole('heading', { name: 'Hero block settings' });
  await settingsPane(page).getByLabel('Alignment', { exact: true }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(heading).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heading).toBeHidden();
  await expectVisibleUnobscuredFocus(page, settingsToggle(page));
});

test('deleting the selected block clears the right pane', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(settingsPane(page).getByRole('heading', { name: 'Hero block settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Hide settings panel', exact: true }).click();
  await canvasCell(page, 'Alpha').getByRole('button', { name: 'Remove component' }).click();
  await expect(canvasTitles(page)).toHaveText(['Text Beta']);
  await expect(settingsPane(page).getByRole('heading', { name: 'Hero block settings' })).toHaveCount(0);
  await expect(page.locator('[data-settings-slot]')).toBeHidden();
  await page.getByRole('button', { name: 'Show settings panel', exact: true }).click();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products', level: 3 })).toBeVisible();
});

test('switching page clears the selection and the right pane shows the store sections again', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({
    components: ordered([hero('a', 'Alpha')]),
    pages: [{ id: 'p-about', title: 'About', slug: 'about', components: ordered([textBlock('t', 'About text')]) }],
  });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  const slot = page.locator('[data-settings-slot]');
  await expect(slot).toBeVisible();
  // Pages is hidden while a block is selected, so the switch is a direct click on its button.
  await settingsPane(page).locator('button', { hasText: /^About$/ }).dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Editing: About' })).toBeVisible();
  await expect(slot).toBeHidden();
  for (const name of ['Publish', 'Pages', 'Navigation', 'Dashboard', 'Store Theme', 'Manage Products']) {
    await expect(settingsPane(page).getByRole('heading', { name, level: 3 })).toBeVisible();
  }
});

test('at 1920 px the canvas extends behind both floating panels', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openBuilder(page, 1);
  const left = await rectOf(library(page));
  // The Editing row spans the whole canvas column (the block grid sits inside padding).
  const canvas = await rectOf(page.getByRole('heading', { name: /^Editing:/ }).locator('..'));
  const right = await rectOf(settingsPane(page));
  expect(Math.round(left.x)).toBe(24);
  expect(Math.round(1920 - (right.x + right.width))).toBe(24);
  expect(canvas.x).toBeLessThan(left.x + left.width);
  expect(canvas.x + canvas.width).toBeGreaterThan(right.x);
  expect(canvas.width).toBeGreaterThan(1920 * 0.9);
  expect(right.x + right.width - left.x).toBeGreaterThanOrEqual(1920 * 0.9);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('Edit reveals a settings pane the owner collapsed; a library Add leaves it collapsed', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  await expect(settingsPane(page)).toBeHidden();
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(settingsPane(page)).toBeVisible();
  await expect(settingsPane(page).getByRole('heading', { name: 'Hero block settings' })).toBeFocused();
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  await expect(settingsPane(page)).toBeHidden();
  await library(page).getByRole('button', { name: 'Add Text Block' }).click();
  await expect(canvasCells(page)).toHaveCount(2);
  await expect(settingsPane(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Show settings panel' })).toBeVisible();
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

test('the settings header is readable in dark mode', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Toggle dark mode' }).click();
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  const header = settingsPane(page).getByRole('heading', { name: 'Hero block settings', level: 3 });
  await expect(header).toBeVisible();
  const fg = await header.evaluate((el) => getComputedStyle(el).color);
  const bg = await header.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
    }
    return 'rgb(255, 255, 255)';
  });
  expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
});

test('clicking a block selects it, clicking empty canvas clears it, and clicking a form field inside a block does not select', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  const form: StoreComponent = { id: 'f', position: 1, type: 'CONTACT_FORM', props: { heading: 'Contact Us', intro: '' } };
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), form]) });
  await openBuilder(page, 2);
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  await canvasCell(page, 'Alpha').getByRole('heading', { name: 'Alpha' }).click();
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  const header = settingsPane(page).getByRole('heading', { name: 'Hero block settings' });
  await expect(header).toBeVisible();
  await expect(header).not.toBeFocused();
  const publish = settingsPane(page).getByRole('button', { name: 'Publish', exact: true });
  expect((await rectOf(publish)).y).toBeLessThan((await rectOf(header)).y);
  // A second click keeps it selected (only Edit toggles).
  await canvasCell(page, 'Alpha').getByRole('heading', { name: 'Alpha' }).click();
  await expect(header).toBeVisible();
  // A field inside another block is interactive: no selection change.
  await canvasCell(page, 'Contact Us').locator('input, textarea').first().click();
  await expect(header).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit contact form block' })).toHaveAttribute('aria-expanded', 'false');
  // Empty canvas clears it.
  const emptyStrip = page.locator('[data-canvas-strip]').first();
  await emptyStrip.click({ position: { x: (await emptyStrip.evaluate((el) => el.clientWidth)) / 2, y: 5 } });
  await expect(header).toBeHidden();
  await expect(settingsPane(page).getByRole('heading', { name: 'Manage Products', level: 3 })).toBeVisible();
});

test('a library item dragged onto the canvas lands there while the right pane shows settings, and after the library is reopened', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'Palette drags are a desktop pointer interaction; the mobile project emulates touch.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([textBlock('a', 'Text Alpha'), textBlock('b', 'Text Beta')]) });
  await openBuilder(page, 2);
  await clickEdit(page, page.getByRole('button', { name: 'Edit text block 1' }));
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
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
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

test('at 1024 px (below xl) settings open inline and the sidebar holds the library last', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'Sets its own viewport; run once on the desktop project.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await page.setViewportSize({ width: 1024, height: 800 });
  await openBuilder(page, 1);
  await expect(settingsPane(page)).toHaveCount(0);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(page.locator('[data-block-panel]').getByLabel('Title', { exact: true })).toHaveValue('Alpha');
  const headings = await library(page).locator('h3').allTextContents();
  expect(headings[0]).toBe('Publish');
  expect(headings[headings.length - 1]).toBe('Add Component');
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('on a phone there is no settings pane and settings open inline', async ({ owner }, info) => {
  test.skip(isDesktop(info), 'Covers the narrow layout; the desktop project runs at xl.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(settingsPane(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /settings panel/ })).toHaveCount(0);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
  await expect(page.locator('[data-block-panel]').getByLabel('Title', { exact: true })).toHaveValue('Alpha');
  expect(await noHorizontalOverflow(page)).toBe(true);
});


test('floating sidebars and their toggles stay reachable as the canvas scrolls', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered(Array.from({ length: 8 }, (_, i) => hero(`float-${i}`, `Section ${i + 1}`))) });
  await openBuilder(page, 8);
  const beforeLeft = await rectOf(library(page));
  const beforeRight = await rectOf(settingsPane(page));
  await page.evaluate(() => window.scrollTo(0, 900));
  expect((await rectOf(library(page))).y).toBe(beforeLeft.y);
  expect((await rectOf(settingsPane(page))).y).toBe(beforeRight.y);
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Hide settings panel' })).toBeInViewport();
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  await expect(library(page)).toBeHidden();
  await expect(settingsPane(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.getByRole('button', { name: 'Show settings panel' }).click();
  await expect(library(page)).toBeInViewport();
  await expect(settingsPane(page)).toBeInViewport();
  expect(await noHorizontalOverflow(page)).toBe(true);
});


test('opened panels receive pointer input in front of the canvas beneath them', async ({ owner }, info) => {
  test.skip(!isDesktop(info), WIDE_ONLY);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('overlay', 'Behind the panels')]) });
  await openBuilder(page, 1);
  for (const id of ['builder-sidebar', 'builder-settings']) {
    expect(await page.locator(`#${id}`).evaluate((panel) => {
      const rect = panel.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 32);
      return hit !== null && panel.contains(hit);
    })).toBe(true);
  }
  const before = await rectOf(canvasGrid(page));
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.getByRole('button', { name: 'Hide settings panel' }).click();
  const after = await rectOf(canvasGrid(page));
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  await expect(page.getByRole('button', { name: 'Edit hero block' })).toBeVisible();
});
