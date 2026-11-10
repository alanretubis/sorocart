import { expect, test } from './fixtures';
import { canvasGrid, hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow, rectOf } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';

const sidebar = (page: import('@playwright/test').Page) => page.locator('#builder-sidebar');

test('the sidebar starts open and holds the palette last, with the management sections in it below xl and in the settings pane from xl', async ({ owner }, info) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(sidebar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toHaveAttribute('aria-expanded', 'true');
  const headings = await sidebar(page).locator('h3').allTextContents();
  if (isDesktop(info)) {
    // The desktop project runs at 1280 px (xl): the sidebar is the library only.
    expect(headings).toEqual(['Add Component']);
    const pane = await page.locator('#builder-settings').locator('h3').allTextContents();
    expect(pane).toEqual(['Publish', 'Pages', 'Navigation', 'Dashboard', 'Store Theme', 'Manage Products']);
  } else {
    expect(headings.slice(-2)).toEqual(['Manage Products', 'Add Component']);
  }
  await expect(sidebar(page).getByRole('button', { name: 'Add Hero' })).toBeVisible();
});

test('hiding the sidebar leaves only its toggle, and the canvas widens on a wide screen', async ({ owner }, info) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const before = await rectOf(canvasGrid(page));
  await reviewShot(page, 'builder-sidebar-open');
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(sidebar(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add Hero' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
  const after = await rectOf(canvasGrid(page));
  await reviewShot(page, 'builder-sidebar-collapsed');
  if (isDesktop(info)) expect(after.width).toBeGreaterThan(before.width * 1.2);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(sidebar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Hero' })).toBeVisible();
});

test('nothing in a hidden sidebar can be reached with the keyboard', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const toggle = page.getByRole('button', { name: 'Show sidebar' });
  await toggle.focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    const insideSidebar = await page.evaluate(() => !!document.activeElement?.closest('#builder-sidebar'));
    expect(insideSidebar).toBe(false);
  }
});

test('the sidebar choice is remembered across a reload, both ways', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
  await expect(sidebar(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await expect(sidebar(page)).toBeVisible();
});

test('on a wide screen the sidebar sticks and scrolls on its own so the palette stays reachable', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The sidebar only sticks and scrolls on its own from the lg breakpoint (1024 px).');
  const { page, api } = owner;
  // A canvas taller than the sidebar, as a real store has, gives the page room to scroll.
  const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  await api.saveDraft({ components: ordered(titles.map((t, i) => hero(`h${i}`, t))) });
  await openBuilder(page, titles.length);
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  expect(await sidebar(page).evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  expect((await rectOf(sidebar(page))).height).toBeLessThanOrEqual(viewportHeight * 0.7 + 1);
  // Once the page has scrolled past its header the sidebar stays in view.
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(async () => (await rectOf(sidebar(page))).y).toBeLessThanOrEqual(20);
  const stuck = await rectOf(sidebar(page));
  expect(stuck.y).toBeGreaterThanOrEqual(0);
  expect(stuck.y + stuck.height).toBeLessThanOrEqual(viewportHeight);
  // The palette is at the end of the sidebar: reaching it scrolls the sidebar, not the page.
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const add = sidebar(page).getByRole('button', { name: 'Add Hero' });
  await add.scrollIntoViewIfNeeded();
  await expect(add).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(scrollBefore + 1);
  await add.click();
  await expect(page.locator('[data-block-cell]')).toHaveCount(titles.length + 1);
});

test('the palette in the sidebar adds a block from the keyboard-friendly Add button', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await sidebar(page).getByRole('button', { name: 'Add Text Block' }).click();
  await expect(page.locator('[data-block-cell]')).toHaveCount(2);
  await expect.poll(async () => (await api.readDraft()).components.length).toBe(2);
});

test('the library shows group headings, search narrows it, and Add inserts the found block', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const bar = sidebar(page);
  const count = bar.getByRole('status').filter({ hasText: /components?/ });
  await expect(bar.getByRole('heading', { level: 4, name: 'Banners and promos' })).toBeVisible();
  await expect(bar.getByRole('heading', { level: 4, name: 'Media' })).toBeVisible();
  await expect(count).toHaveText('13 components');
  await bar.getByRole('searchbox', { name: 'Search components' }).fill('photo');
  await expect(count).toHaveText('2 components');
  await expect(bar.getByRole('button', { name: 'Add Image Gallery' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Add Hero' })).toBeHidden();
  await expect(bar.getByRole('heading', { level: 4, name: 'Banners and promos' })).toBeHidden();
  await bar.getByRole('button', { name: 'Add Image', exact: true }).click();
  await expect(page.locator('[data-block-cell]')).toHaveCount(2);
  await expect.poll(async () => (await api.readDraft()).components.map((c) => c.type)).toEqual(['HERO', 'IMAGE']);
  await bar.getByRole('searchbox', { name: 'Search components' }).fill('zzz');
  await expect(count).toHaveText('No components match “zzz”.');
});
