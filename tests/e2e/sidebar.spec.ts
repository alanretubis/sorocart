import { expect, test } from './fixtures';
import { canvasGrid, hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow, rectOf } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';

const sidebar = (page: import('@playwright/test').Page) => page.locator('#builder-sidebar');

test('the library starts open on desktop and can be opened from Blocks on mobile', async ({ owner }, info) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1, { openBlocks: false });
  if (!isDesktop(info)) {
    await expect(sidebar(page)).toBeHidden();
    await page.getByRole('button', { name: 'Blocks', exact: true }).click();
  }
  await expect(sidebar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Hide blocks$/i })).toHaveAttribute('aria-expanded', 'true');
  expect(await sidebar(page).locator('h3').allTextContents()).toEqual(['Add Component']);
  await expect(sidebar(page).getByRole('button', { name: 'Add Hero' })).toBeVisible();
});

test('closing the library lets the desktop canvas use the full width', async ({ owner }, info) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const before = await rectOf(canvasGrid(page));
  await reviewShot(page, 'builder-sidebar-open');
  await page.getByRole('button', { name: /^Hide blocks$/i }).click();
  await expect(sidebar(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add Hero' })).toBeHidden();
  await expect(page.getByRole('button', { name: /^(Show Blocks|Blocks)$/ })).toBeVisible();
  const after = await rectOf(canvasGrid(page));
  await reviewShot(page, 'builder-sidebar-collapsed');
  if (isDesktop(info)) {
    expect(after.width).toBeGreaterThan(before.width);
    expect(after.x).toBeLessThan(before.x);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.getByRole('button', { name: /^(Show Blocks|Blocks)$/ }).click();
  await expect(sidebar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Hero' })).toBeVisible();
});

test('nothing in a hidden sidebar can be reached with the keyboard', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: /^Hide blocks$/i }).click();
  const toggle = page.getByRole('button', { name: /^(Show Blocks|Blocks)$/ });
  await toggle.focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    const insideSidebar = await page.evaluate(() => !!document.activeElement?.closest('#builder-sidebar'));
    expect(insideSidebar).toBe(false);
  }
});

test('the desktop sidebar choice is remembered across reloads', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The phone library opens on demand each visit.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: /^Hide blocks$/i }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: /^(Show Blocks|Blocks)$/ })).toBeVisible();
  await expect(sidebar(page)).toBeHidden();
  await page.getByRole('button', { name: /^(Show Blocks|Blocks)$/ }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Hide blocks$/i })).toBeVisible();
  await expect(sidebar(page)).toBeVisible();
});

test('on a wide screen the floating sidebar stays in view and scrolls independently', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The sidebar only sticks and scrolls on its own from the lg breakpoint (1024 px).');
  const { page, api } = owner;
  // A canvas taller than the sidebar, as a real store has, gives the page room to scroll.
  const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  await api.saveDraft({ components: ordered(titles.map((t, i) => hero(`h${i}`, t))) });
  await openBuilder(page, titles.length);
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  expect(await sidebar(page).evaluate((el) => getComputedStyle(el.querySelector('[data-library-scroll]')!).overflowY)).toBe('auto');
  expect((await rectOf(sidebar(page))).height).toBeLessThanOrEqual(viewportHeight - 96);
  // Once the page has scrolled past its header the sidebar stays in view.
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(async () => (await rectOf(sidebar(page))).y).toBe(80);
  const stuck = await rectOf(sidebar(page));
  expect(stuck.height).toBeGreaterThan(viewportHeight * 0.8);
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
  await expect(bar.getByRole('heading', { level: 4, name: /^Banners and promos/ })).toBeVisible();
  await expect(bar.getByRole('heading', { level: 4, name: /^Media/ })).toBeVisible();
  await expect(count).toHaveText('16 components');
  await bar.getByRole('searchbox', { name: 'Search components' }).fill('photo');
  await expect(count).toHaveText('2 components');
  await expect(bar.getByRole('button', { name: 'Add Image Gallery' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Add Hero' })).toBeHidden();
  await expect(bar.getByRole('heading', { level: 4, name: /^Banners and promos/ })).toBeHidden();
  await bar.getByRole('button', { name: 'Add Image', exact: true }).click();
  await expect(page.locator('[data-block-cell]')).toHaveCount(2);
  await expect.poll(async () => (await api.readDraft()).components.map((c) => c.type)).toEqual(['HERO', 'IMAGE']);
  await bar.getByRole('searchbox', { name: 'Search components' }).fill('zzz');
  await expect(count).toHaveText('No components match “zzz”.');
});

test.describe('the library at scale', () => {
  const group = (page: import('@playwright/test').Page, name: string) => sidebar(page).getByRole('button', { name: new RegExp(`^${name} \\(`) });

  test('the pane scrolls the library and the search field stays at the top of it', async ({ owner }, info) => {
    test.skip(!isDesktop(info), 'The pane scrolls on its own from the lg breakpoint.');
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
    await openBuilder(page, 1);
    const bar = sidebar(page);
    // The floating pane stays inside the viewport, independently of page scroll.
    await page.evaluate(() => window.scrollTo(0, 400));
    await expect.poll(async () => (await rectOf(bar)).y).toBeLessThan(100);
    const scroller = bar.locator('[data-library-scroll]');
    expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await scroller.evaluate((el) => el.scrollTop > 0)).toBe(true);
    const search = bar.getByRole('searchbox', { name: 'Search components' });
    await expect(search).toBeInViewport();
    const pane = await rectOf(bar);
    const box = await rectOf(search);
    expect(box.y).toBeGreaterThanOrEqual(pane.y);
    expect(box.y + box.height).toBeLessThanOrEqual(pane.y + 160);
    // The last group is reachable at the same time.
    await expect(bar.getByRole('button', { name: 'Add Footer' })).toBeInViewport();
  });

  test('collapsing a group hides its Add buttons; searching expands matching groups; clearing restores', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
    await openBuilder(page, 1);
    const bar = sidebar(page);
    await group(page, 'Media').click();
    await expect(group(page, 'Media')).toHaveAttribute('aria-expanded', 'false');
    await expect(bar.getByRole('button', { name: 'Add Image Gallery' })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Add Hero' })).toBeVisible();
    await bar.getByRole('searchbox', { name: 'Search components' }).fill('photo');
    await expect(bar.getByRole('button', { name: 'Add Image Gallery' })).toBeVisible();
    await expect(group(page, 'Media')).toBeDisabled();
    await bar.getByRole('searchbox', { name: 'Search components' }).fill('');
    await expect(bar.getByRole('button', { name: 'Add Image Gallery' })).toHaveCount(0);
    await expect(group(page, 'Media')).toHaveAttribute('aria-expanded', 'false');
  });

  test('Tab does not reach the buttons of a collapsed group', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
    await openBuilder(page, 1);
    const bar = sidebar(page);
    await group(page, 'Banners and promos').click();
    await bar.getByRole('searchbox', { name: 'Search components' }).focus();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
    }
    expect(seen.join('|')).not.toMatch(/Add (Hero|Button|Notice Banner|Promo Rail)/);
    expect(seen[0]).toMatch(/^Banners and promos \(4\)/);
  });
});


test('library cards fit the pane and search recovery keeps keyboard focus', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  const bar = sidebar(page);
  const search = bar.getByRole('searchbox', { name: 'Search components' });
  const cards = bar.locator('[data-library-item]');
  await expect(cards).toHaveCount(16);
  for (const card of await cards.all()) {
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await search.fill('not-a-component');
  await expect(bar.getByText('Try a different search')).toBeVisible();
  await bar.getByRole('button', { name: 'Show all components' }).click();
  await expect(search).toBeFocused();
  await expect(cards).toHaveCount(16);
  await search.fill('photo');
  await bar.getByRole('button', { name: 'Clear component search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await search.fill('shop');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(bar).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
});
