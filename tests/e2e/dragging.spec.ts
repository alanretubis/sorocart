import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { dragWithMouse, rectOf, sameRow } from './helpers/layout';
import {
  canvasCell,
  canvasGrid,
  canvasTitles,
  clickEdit,
  expectedSpanWidth,
  gridGap,
  hero,
  isDesktop,
  openBuilder,
  ordered,
  textBlock,
  titlesOf,
} from './helpers/blocks';

const MOBILE_POINTER =
  'Pointer resizing and palette drags are desktop interactions: the resize handle is hidden below md (768 px); the mobile project has a separate real-touch reorder test.';

/** Scrolls the window so the element's top sits `y` px below the top of the viewport. */
async function scrollElementTo(el: Locator, y: number): Promise<void> {
  await el.evaluate((node, offset) => {
    const top = node.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top - offset);
  }, y);
}

/** Scrolls the window so the element's top sits `fromBottom` px above the bottom of the viewport. */
async function placeLowInViewport(page: Page, el: Locator, fromBottom: number): Promise<void> {
  const height = await page.evaluate(() => window.innerHeight);
  await scrollElementTo(el, height - fromBottom);
}

// dnd-kit auto-scrolls the window while the pointer is in the outer 20% of the viewport, so a
// drag that starts or ends there scrolls the page under the pointer. Pointer drags here start
// and end inside the middle band, as a person dragging within view would.
async function expectInMiddleBand(page: Page, el: Locator): Promise<void> {
  const height = await page.evaluate(() => window.innerHeight);
  const r = await rectOf(el);
  const centre = r.y + r.height / 2;
  expect(centre).toBeGreaterThan(height * 0.2);
  expect(centre).toBeLessThan(height * 0.8);
}

const widthOf = async (page: Page, title: string) => (await rectOf(canvasCell(page, title))).width;

test('a mouse drag of the grip moves a block to a new position', async ({ owner }, info) => {
  test.skip(!isDesktop(info), MOBILE_POINTER);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Block Alpha'), hero('b', 'Block Beta'), hero('c', 'Block Gamma')]) });
  await openBuilder(page, 3);
  if (isDesktop(info)) await page.getByRole('button', { name: 'Hide settings panel', exact: true }).click();
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await scrollElementTo(canvasGrid(page), 170);
  const grip = page.getByRole('button', { name: 'Drag to reorder hero block 1' });
  const beta = canvasCell(page, 'Block Beta');
  await expectInMiddleBand(page, grip);
  await expectInMiddleBand(page, beta);
  await dragWithMouse(page, grip, beta, {
    steps: 20,
    // Over Beta, the sortable grid slides Beta up into Alpha's place: release only once it has.
    beforeRelease: () => expect.poll(() => beta.evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/translate3d\(0px, -/),
  });
  const expected = ['Block Beta', 'Block Alpha', 'Block Gamma'];
  await expect(canvasTitles(page)).toHaveText(expected);
  await expect.poll(async () => titlesOf(await api.readDraft())).toEqual(expected);
});

test('a touch drag reorders blocks on a phone', async ({ owner }, info) => {
  test.skip(isDesktop(info), 'Uses real touch events in the mobile project.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha'), hero('b', 'Beta'), hero('c', 'Gamma')]) });
  await openBuilder(page, 3);
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  const grid = canvasGrid(page);
  await grid.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 140));
  const grip = page.getByRole('button', { name: 'Drag to reorder hero block 1', exact: true });
  const target = canvasCell(page, 'Beta');
  await grip.scrollIntoViewIfNeeded();
  const start = await rectOf(grip);
  const end = await rectOf(target);
  const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  const to = { x: end.x + end.width / 2, y: end.y + end.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let step = 1; step <= 20; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{
          x: from.x + ((to.x - from.x) * step) / 20,
          y: from.y + ((to.y - from.y) * step) / 20,
        }],
      });
      await page.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }

  const expected = ['Beta', 'Alpha', 'Gamma'];
  await expect(canvasTitles(page)).toHaveText(expected);
  await expect.poll(async () => titlesOf(await api.readDraft())).toEqual(expected);
});

test('the resize handle shows from md up and is hidden on a phone', async ({ owner }, info) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Resizable')]) });
  await openBuilder(page, 1);
  if (isDesktop(info)) await page.getByRole('button', { name: 'Hide settings panel', exact: true }).click();
  const handle = page.getByRole('slider', { name: 'Resize hero block' });
  if (isDesktop(info)) await expect(handle).toBeVisible();
  else await expect(handle).toBeHidden();
});

test('dragging the resize handle changes the width and shows the span badge', async ({ owner }, info) => {
  test.skip(!isDesktop(info), MOBILE_POINTER);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Resizable')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Hide settings panel', exact: true }).click();
  const grid = canvasGrid(page);
  const handle = page.getByRole('slider', { name: 'Resize hero block' });
  await handle.scrollIntoViewIfNeeded();
  const step = ((await rectOf(grid)).width + (await gridGap(grid))) / 12;
  const h = await rectOf(handle);
  const startX = h.x + h.width / 2;
  const y = h.y + h.height / 2;

  expect(await widthOf(page, 'Resizable')).toBeCloseTo((await rectOf(grid)).width, 0);
  await page.mouse.move(startX, y);
  await page.mouse.down();
  // 12 -> 6: six columns to the left, in small real moves.
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (6 * step * i) / 12, y);
  await expect(handle.getByText('6/12')).toBeVisible();
  expect(await widthOf(page, 'Resizable')).toBeCloseTo(await expectedSpanWidth(grid, 6), 0);
  // 6 -> 4: two more columns.
  for (let i = 1; i <= 6; i++) await page.mouse.move(startX - 6 * step - (2 * step * i) / 6, y);
  await expect(handle.getByText('4/12')).toBeVisible();
  await page.mouse.up();
  await expect(handle.getByText('4/12')).toHaveCount(0);
  expect(await widthOf(page, 'Resizable')).toBeCloseTo(await expectedSpanWidth(grid, 4), 0);
  await expect(handle).toHaveAttribute('aria-valuenow', '4');
  await expect.poll(async () => (await api.readDraft()).components[0]?.layout?.span).toBe(4);
});

test('the focused resize slider steps through spans with the arrow keys', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The resize slider is display:none below md (768 px), so it cannot take focus on the mobile project.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Keyed')]) });
  await openBuilder(page, 1);
  const grid = canvasGrid(page);
  const handle = page.getByRole('slider', { name: 'Resize hero block' });
  await handle.focus();
  for (const [key, span] of [['ArrowLeft', 9], ['ArrowLeft', 8], ['ArrowRight', 9], ['Home', 3], ['End', 12]] as const) {
    await page.keyboard.press(key);
    await expect(handle).toHaveAttribute('aria-valuenow', String(span));
    await expect(handle).toBeFocused();
    expect(await widthOf(page, 'Keyed')).toBeCloseTo(await expectedSpanWidth(grid, span), 0);
  }
  await page.keyboard.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '9');
  await expect.poll(async () => (await api.readDraft()).components[0]?.layout?.span).toBe(9);
});

test('keyboard reorder moves a block on a page that scrolls and keeps focus on the grip', async ({ owner }) => {
  const { page, api } = owner;
  const titles = Array.from({ length: 9 }, (_, i) => `Tall ${i + 1}`);
  await api.saveDraft({ components: ordered(titles.map((t, i) => hero(`t${i}`, t, { minHeight: 'md' }))) });
  await openBuilder(page, titles.length);
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight * 2)).toBe(true);

  const grip = canvasCell(page, 'Tall 3').getByRole('button', { name: /^Drag to reorder/ });
  await placeLowInViewport(page, grip, 60);
  const scrolledBefore = await page.evaluate(() => window.scrollY);
  expect(scrolledBefore).toBeGreaterThan(0);
  await grip.focus();

  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  // The block moves below the fold, so the page scrolls to keep its grip in view.
  await expect(grip).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolledBefore);
  await page.keyboard.press('Space');

  const expected = ['Tall 1', 'Tall 2', 'Tall 4', 'Tall 5', 'Tall 3', 'Tall 6', 'Tall 7', 'Tall 8', 'Tall 9'];
  await expect(canvasTitles(page)).toHaveText(expected);
  await expect(grip).toBeFocused();
  await expect(grip).toBeInViewport();
  await expect.poll(async () => titlesOf(await api.readDraft())).toEqual(expected);
});

test('a palette drag inserts a new block before the block it lands on', async ({ owner }, info) => {
  test.skip(!isDesktop(info), MOBILE_POINTER);
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([textBlock('a', 'Text Alpha'), textBlock('b', 'Text Beta'), textBlock('c', 'Text Gamma')]) });
  await openBuilder(page, 3);
  const paletteGrip = page.getByRole('button', { name: 'Drag Hero onto the canvas' });
  // The palette is the last section of the sidebar, which scrolls on its own: bring the canvas
  // into view first (the sidebar sticks to the top once the page has scrolled), then reveal the
  // grip inside the sidebar.
  await scrollElementTo(canvasGrid(page), 170);
  await paletteGrip.scrollIntoViewIfNeeded();
  const beta = canvasCell(page, 'Text Beta');
  await expectInMiddleBand(page, paletteGrip);
  await expectInMiddleBand(page, beta);
  await dragWithMouse(page, paletteGrip, beta, {
    steps: 20,
    // The insert marker shows on the block the new one will go before.
    beforeRelease: () => expect(beta.locator('[data-insert-marker]')).toBeVisible(),
  });
  const expected = ['Text Alpha', 'New Hero Title', 'Text Beta', 'Text Gamma'];
  await expect(canvasTitles(page)).toHaveText(expected);
  await expect.poll(async () => titlesOf(await api.readDraft())).toEqual(expected);
});

test('below xl the settings panel opens on its own row after the open block’s row', async ({ owner }, info) => {
  const { page, api } = owner;
  // From xl (1280 px) settings open in the right pane (tests/e2e/builder-layout.spec.ts); the
  // inline panel is the layout below it, so the desktop project checks it at lg width.
  if (isDesktop(info)) await page.setViewportSize({ width: 1100, height: 800 });
  await api.saveDraft({
    components: ordered([hero('a', 'Half Alpha', { span: 6 }), hero('b', 'Half Beta', { span: 6 }), hero('c', 'Full Gamma')]),
  });
  await openBuilder(page, 3);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block 1' }));
  const panel = page.locator('[data-block-panel]');
  await expect(panel.getByRole('tab', { name: 'Content' })).toBeVisible();

  const a = await rectOf(canvasCell(page, 'Half Alpha'));
  const b = await rectOf(canvasCell(page, 'Half Beta'));
  const c = await rectOf(canvasCell(page, 'Full Gamma'));
  const p = await rectOf(panel);
  const g = await rectOf(canvasGrid(page));
  // Below md the halves stack, but the panel still follows the whole (md) row.
  expect(sameRow(a, b)).toBe(isDesktop(info));
  expect(p.y).toBeGreaterThanOrEqual(Math.max(a.y + a.height, b.y + b.height) - 1);
  expect(c.y).toBeGreaterThanOrEqual(p.y + p.height - 1);
  expect(Math.abs(p.x - g.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(p.width - g.width)).toBeLessThanOrEqual(1);
});
