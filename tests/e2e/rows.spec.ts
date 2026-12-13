import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, hero, openBuilder, ordered, textBlock } from './helpers/blocks';
import { storePage } from './helpers/builder';
import { computedStyle, contrastRatio } from './helpers/layout';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';
import type { ProductDTO } from '../../src/types/product';
import type { PromoCard, ProductRowProps, StoreComponent } from '../../src/types/store';
import { storefrontUrl } from './helpers/store';

/** Opens a block's settings; a block just added from the palette may already have them open. */
async function openSettings(page: Page, name: string): Promise<void> {
  const edit = page.getByRole('button', { name: `Edit ${name} block` });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
}

/** Adds products named `<prefix> 1` ... `<prefix> n`, one after another. */
async function addProducts(api: StoreApi, prefix: string, count: number): Promise<ProductDTO[]> {
  const out: ProductDTO[] = [];
  for (let i = 1; i <= count; i++) out.push(await api.addProduct({ name: `${prefix} ${i}`, priceAmount: i, description: 'A fine thing for the shelf.' }));
  return out;
}

const row = (props: Partial<ProductRowProps> = {}): StoreComponent => ({
  id: 'row1',
  position: 0,
  type: 'PRODUCT_ROW',
  props: { heading: 'Featured products', source: 'all', productIds: [], limit: 12, showSeeAll: true, seeAllLabel: 'See all', ...props },
});

const cards = (page: Page): Locator => page.locator('[data-row-card]');
const track = (page: Page): Locator => page.locator('[data-scroll-track]');
const scrollLeft = (loc: Locator): Promise<number> => loc.evaluate((el) => el.scrollLeft);
/** Below this width the arrows are hidden: touch scrolling is native and a card is never covered. */
const ARROWS_FROM = 640;

/** True when the element at a point 6px inside the card's edge, at mid height, is the card or inside it. */
const reachesEdge = (c: Locator, edge: 'left' | 'right'): Promise<boolean> =>
  c.evaluate((el, side) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(side === 'left' ? r.left + 6 : r.right - 6, r.top + r.height / 2);
    return hit !== null && el.contains(hit);
  }, edge);

/** Scrolls a row to its end without the arrows (as touch does) and waits until it stops moving. */
async function scrollToEndByTouch(t: Locator): Promise<void> {
  await t.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'auto' }));
  await expect.poll(() => t.evaluate((el) => Math.abs(el.scrollWidth - el.clientWidth - el.scrollLeft))).toBeLessThan(2);
}

test('a product row shows all products, then a picked selection in pick order, after publishing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [one, two, three] = (await addProducts(api, 'Lamp', 3)).map((p) => p.name);
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Product Row' }).click();
  await openSettings(page, 'product row');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Featured products' })).toBeVisible();
  await expect(cards(page)).toHaveCount(3);
  for (const name of [one, two, three]) await expect(cards(page).filter({ hasText: name })).toHaveCount(1);

  // Pick the third, then the first.
  await page.goto('/');
  await page.getByRole('heading', { name: /^Editing:/ }).waitFor();
  await openSettings(page, 'product row');
  await page.getByRole('combobox', { name: 'Source' }).click();
  await page.getByRole('option', { name: 'Products I pick' }).click();
  await page.getByRole('checkbox', { name: new RegExp(`^${three},`) }).check();
  await page.getByRole('checkbox', { name: new RegExp(`^${one},`) }).check();
  await expect
    .poll(async () => {
      const [first] = (await api.readDraft()).components;
      return first?.type === 'PRODUCT_ROW' ? [first.props.source, first.props.productIds.length] : null;
    })
    .toEqual(['picked', 2]);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText(three);
  await expect(cards(page).nth(1)).toContainText(one);
});

test('deleting a picked product leaves the others and no error', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [a, b, c] = await addProducts(api, 'Chair', 3);
  await api.saveDraft({ components: ordered([hero('h', 'Welcome'), row({ source: 'picked', productIds: [b.id, a.id, c.id] })]) });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(3);

  const res = await page.request.delete(`/api/store/products/${a.id}`, { headers: { Origin: new URL(page.url()).origin } });
  expect(res.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Featured products' })).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText(b.name);
  await expect(cards(page).nth(1)).toContainText(c.name);
  await expect(page.getByText(/unknown component|something went wrong|error/i)).toHaveCount(0);

  // With every pick gone the block, and its heading, disappear.
  for (const p of [b, c]) expect((await page.request.delete(`/api/store/products/${p.id}`, { headers: { Origin: new URL(page.url()).origin } })).ok()).toBe(true);
  await page.reload();
  // Wait for another block to render, so the row's absence is not just an unrendered page.
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await expect(page.getByText(/Loading (store|products)\.\.\./)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Featured products' })).toHaveCount(0);
});

test('the row scrolls (by touch at 375 px, with the arrow buttons at 1280 px) and the page never scrolls sideways', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await addProducts(api, 'Rug', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(await storefrontUrl(api));
    await expect(cards(page)).toHaveCount(12);
    const left = page.getByRole('button', { name: 'Scroll left' });
    const right = page.getByRole('button', { name: 'Scroll right' });
    expect(await noHorizontalOverflow(page)).toBe(true);
    if (width < ARROWS_FROM) {
      await expect(right).toBeHidden();
      await expect(left).toBeHidden();
      await scrollToEndByTouch(track(page));
      expect(await noHorizontalOverflow(page)).toBe(true);
      continue;
    }
    await expect(right).toBeVisible();
    await expect(left).toHaveAttribute('aria-disabled', 'true');

    await right.click();
    await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(100);
    await expect(left).not.toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);

    for (let i = 0; i < 12 && (await right.getAttribute('aria-disabled')) !== 'true'; i++) {
      const before = await scrollLeft(track(page));
      await right.click();
      await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(before);
    }
    await expect(right).toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);

    await left.click();
    await expect(right).not.toHaveAttribute('aria-disabled', 'true');
  }
});

test('See all opens the results page', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [a] = await addProducts(api, 'Vase', 2);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  const link = page.getByRole('link', { name: 'See all' });
  await expect(link).toHaveAttribute('href', `${await storefrontUrl(api)}/products`);
  await link.click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/products`);
  await expect(page.getByText(a.name, { exact: true })).toBeVisible();
});

test('the row is a labelled region that Tab reaches and the arrow keys scroll, with no axe violations', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await addProducts(api, 'Pot', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(12);
  const region = page.getByRole('region', { name: 'Featured products' });
  await expect(region).toBeVisible();
  const scroller = track(page);
  await expect(scroller).toHaveAttribute('tabindex', '0');

  for (let i = 0; i < 30 && !(await scroller.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(scroller).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scrollLeft(scroller)).toBeGreaterThan(0);

  const results = await new AxeBuilder({ page }).withRules(['scrollable-region-focusable', 'aria-allowed-attr']).analyze();
  expect(results.violations).toEqual([]);
});

test('the arrows do not cover the first or last card', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  test.skip((page.viewportSize()?.width ?? 0) < ARROWS_FROM, 'the arrows are hidden on narrow screens; the 375 px test covers the cards there');
  await addProducts(api, 'Mug', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(12);
  const right = page.getByRole('button', { name: 'Scroll right' });
  await expect(right).toBeVisible();

  /** True when the element under a point 6px inside the card's edge, at mid height, is the card or inside it. */
  const reaches = (card: Locator, edge: 'left' | 'right') =>
    card.evaluate((el, side) => {
      const r = el.getBoundingClientRect();
      const x = side === 'left' ? r.left + 6 : r.right - 6;
      const hit = document.elementFromPoint(x, r.top + r.height / 2);
      return hit !== null && el.contains(hit);
    }, edge);

  expect(await reaches(cards(page).first(), 'left')).toBe(true);
  for (let i = 0; i < 12 && (await right.getAttribute('aria-disabled')) !== 'true'; i++) {
    const before = await scrollLeft(track(page));
    await right.click();
    await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(before);
  }
  await expect(right).toHaveAttribute('aria-disabled', 'true');
  expect(await reaches(cards(page).last(), 'right')).toBe(true);
});

// ---- Promo rail ----

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const GOOD_IMAGE = 'https://images.test/card.png';
const BROKEN_IMAGE = 'https://images.test/broken.png';
const ABOUT = storePage('about-id', 'About us', 'about-us', [textBlock('t', 'About heading')]);
const SALE = storePage('sale-id', 'Sale', 'sale', [textBlock('t2', 'Sale heading')]);

/** Answers the test image host: 404 for anything named broken, a 1x1 PNG otherwise. Register before navigating. */
async function serveCardImages(page: Page): Promise<void> {
  await page.route('https://images.test/**', (route) =>
    route.request().url().endsWith('/broken.png') ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
  );
}

const card = (id: string, extra: Partial<PromoCard> = {}): PromoCard => ({ id, heading: `Card ${id}`, subline: '', imageUrl: '', finePrint: '', background: null, link: null, ...extra });
const rail = (cards: PromoCard[], heading = 'Deals'): StoreComponent => ({ id: 'rail1', position: 0, type: 'PROMO_RAIL', props: { heading, cards } });

test('a promo rail is added, edited and published, and its card link navigates', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveCardImages(page);
  await api.saveDraft({ pages: [ABOUT] });
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Promo Rail' }).click();
  await openSettings(page, 'promo rail');
  await page.getByLabel('Heading', { exact: true }).fill('Weekend deals');
  await page.getByLabel('Card heading', { exact: true }).first().fill('Hot <b>picks</b>');
  await page.getByLabel('Image address', { exact: true }).first().fill(GOOD_IMAGE);
  await page.getByLabel('Card background colour', { exact: true }).first().fill('#112233');
  await page.getByRole('combobox', { name: 'Link' }).first().click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect
    .poll(async () => {
      const [first] = (await api.readDraft()).components;
      const c = first?.type === 'PROMO_RAIL' ? first.props.cards[0] : undefined;
      return c ? [c.heading, c.imageUrl, c.background, c.link] : null;
    })
    .toEqual(['Hot <b>picks</b>', GOOD_IMAGE, '#112233', { kind: 'page', pageId: 'about-id' }]);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Weekend deals' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weekend deals' })).toBeVisible();
  await expect(cards(page)).toHaveCount(3);
  const first = page.getByRole('link', { name: 'Hot <b>picks</b>' });
  await expect(first).toHaveAttribute('href', `${await storefrontUrl(api)}/about-us`);
  expect(await computedStyle(first, 'background-color')).toBe('rgb(17, 34, 51)');
  expect(contrastRatio(await computedStyle(first, 'color'), 'rgb(17, 34, 51)')).toBeGreaterThanOrEqual(4.5);
  await expect(first.locator('img')).toHaveAttribute('alt', '');
  await first.click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/about-us`);
  await expect(page.getByRole('heading', { name: 'About heading' })).toBeVisible();
});

test('a promo rail with images, links and colours is published and each card link navigates', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveCardImages(page);
  await page.context().route('https://elsewhere.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Elsewhere</title><h1>Elsewhere</h1>' }));
  await api.saveDraft({
    pages: [ABOUT, SALE],
    components: ordered([
      hero('h', 'Welcome'),
      rail([
        card('a', { heading: 'About', subline: 'Who we are', imageUrl: GOOD_IMAGE, finePrint: 'Since 2020', background: '#fef3c7', link: { kind: 'page', pageId: 'about-id' } }),
        card('b', { heading: 'Sale', imageUrl: GOOD_IMAGE, background: '#0f172a', link: { kind: 'page', pageId: 'sale-id' } }),
        card('c', { heading: 'Elsewhere', background: '#dcfce7', link: { kind: 'url', href: 'https://elsewhere.test/page' } }),
        card('d', { heading: 'Just a card' }),
      ]),
    ]),
  });
  await api.publish();
  const home = await storefrontUrl(api);

  await page.goto(home);
  await expect(cards(page)).toHaveCount(4);
  // Only the cards with a link are links; the static card is not.
  await expect(page.getByRole('region', { name: 'Deals' }).getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Just a card' })).toHaveCount(0);
  expect(await computedStyle(page.getByRole('link', { name: 'Sale' }), 'color')).toBe('rgb(255, 255, 255)');

  await page.getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(`${home}/about-us`);
  await expect(page.getByRole('heading', { name: 'About heading' })).toBeVisible();

  await page.goto(home);
  await page.getByRole('link', { name: 'Sale' }).click();
  await expect(page).toHaveURL(`${home}/sale`);
  await expect(page.getByRole('heading', { name: 'Sale heading' })).toBeVisible();

  await page.goto(home);
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Elsewhere' }).click();
  const opened = await popup;
  await expect(opened).toHaveURL('https://elsewhere.test/page');
});

test('a card whose image fails still shows its heading, readable', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveCardImages(page);
  await api.saveDraft({
    components: ordered([rail([card('a', { heading: 'Lost picture', subline: 'Still here', imageUrl: BROKEN_IMAGE, background: '#1e3a8a' }), card('b', { heading: 'Fine picture', imageUrl: GOOD_IMAGE })])]),
  });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  const broken = cards(page).filter({ hasText: 'Lost picture' });
  await expect(broken).toBeVisible();
  // The failed picture is removed, not left as a broken icon; the working one stays.
  await expect(broken.locator('img')).toHaveCount(0);
  await expect(cards(page).filter({ hasText: 'Fine picture' }).locator('img')).toHaveCount(1);
  await expect(broken.getByText('Still here')).toBeVisible();
  const bg = await computedStyle(broken, 'background-color');
  expect(bg).toBe('rgb(30, 58, 138)');
  expect(contrastRatio(await computedStyle(broken.getByRole('heading'), 'color'), bg)).toBeGreaterThanOrEqual(4.5);
});

test('an unsafe card link is refused by the server and the draft is unchanged', async ({ owner }) => {
  const { api } = owner;
  const safe = rail([card('a', { link: { kind: 'url', href: 'https://example.com/ok' } })]);
  await api.saveDraft({ components: ordered([safe]) });
  const refused = await api.saveLayoutRaw([rail([card('a', { link: { kind: 'url', href: 'javascript:alert(1)' } })])]);
  expect(refused.status).toBe(400);
  expect(refused.error).toBe('layout: promo card link has an unsafe URL');
  const badImage = await api.saveLayoutRaw([rail([card('a', { imageUrl: 'data:image/png;base64,AAAA' })])]);
  expect(badImage.status).toBe(400);
  expect(badImage.error).toBe('layout: promo card image address is unsafe');
  const [stored] = (await api.readDraft()).components;
  expect(stored?.type === 'PROMO_RAIL' && stored.props.cards.map((c) => c.link)).toEqual([{ kind: 'url', href: 'https://example.com/ok' }]);
});

test('the rail scrolls (by touch at 375 px, with the buttons at 1280 px), never moves the page sideways, and shows about five cards at 1280 px', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [rail(Array.from({ length: 8 }, (_, i) => card(`c${i}`, { subline: 'A line of text', background: '#e0f2fe' })))] });
  await api.publish();

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(await storefrontUrl(api));
    await expect(cards(page)).toHaveCount(8);
    const left = page.getByRole('button', { name: 'Scroll left' });
    const right = page.getByRole('button', { name: 'Scroll right' });
    expect(await noHorizontalOverflow(page)).toBe(true);
    if (width < ARROWS_FROM) {
      await expect(right).toBeHidden();
      await expect(left).toBeHidden();
      await scrollToEndByTouch(track(page));
      expect(await noHorizontalOverflow(page)).toBe(true);
      continue;
    }
    await expect(right).toBeVisible();
    await expect(left).toHaveAttribute('aria-disabled', 'true');
    await right.click();
    await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(100);
    await expect(left).not.toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);
    for (let i = 0; i < 12 && (await right.getAttribute('aria-disabled')) !== 'true'; i++) {
      const before = await scrollLeft(track(page));
      await right.click();
      await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(before);
    }
    await expect(right).toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);
  }
  // About five cards show at 1280 px.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(await storefrontUrl(api));
  const trackBox = await track(page).boundingBox();
  const visible = await cards(page).evaluateAll((els, box) => els.filter((el) => {
    const r = el.getBoundingClientRect();
    return box !== null && r.left >= box.x - 1 && r.right <= box.x + box.width + 1;
  }).length, trackBox);
  expect(visible).toBeGreaterThanOrEqual(4);
  expect(visible).toBeLessThanOrEqual(5);
});

test('the arrows do not intercept a click on the first or last promo card', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  test.skip((page.viewportSize()?.width ?? 0) < ARROWS_FROM, 'the arrows are hidden on narrow screens; the 375 px test covers the cards there');
  await api.saveDraft({
    pages: [ABOUT],
    components: [rail(Array.from({ length: 8 }, (_, i) => card(`c${i}`, { link: { kind: 'page', pageId: 'about-id' } })))],
  });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(8);
  const right = page.getByRole('button', { name: 'Scroll right' });
  await expect(right).toBeVisible();
  const reaches = (c: Locator, edge: 'left' | 'right') =>
    c.evaluate((el, side) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(side === 'left' ? r.left + 6 : r.right - 6, r.top + r.height / 2);
      return hit !== null && el.contains(hit);
    }, edge);

  expect(await reaches(cards(page).first(), 'left')).toBe(true);
  for (let i = 0; i < 12 && (await right.getAttribute('aria-disabled')) !== 'true'; i++) {
    const before = await scrollLeft(track(page));
    await right.click();
    await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(before);
  }
  await expect(right).toHaveAttribute('aria-disabled', 'true');
  expect(await reaches(cards(page).last(), 'right')).toBe(true);
  // A real click on the last card goes to its link, not to an arrow.
  await cards(page).last().click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/about-us`);
});

test('Tab visits the linked promo cards in order and each shows a visible focus ring inside the card', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({
    pages: [ABOUT],
    components: ordered([
      rail([
        card('a', { heading: 'Dark card', subline: 'Blue', background: '#1d4ed8', link: { kind: 'page', pageId: 'about-id' } }),
        card('b', { heading: 'Light card', subline: 'Cream', background: '#fef3c7', link: { kind: 'page', pageId: 'about-id' } }),
        card('c', { heading: 'Black card', subline: 'Night', background: '#000000', link: { kind: 'url', href: 'https://example.com' } }),
        card('d', { heading: 'Static card' }),
      ]),
    ]),
  });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(cards(page)).toHaveCount(4);

  const expected: Array<[RegExp, string]> = [
    [/^Dark card/, '#1d4ed8'],
    [/^Light card/, '#fef3c7'],
    [/^Black card/, '#000000'],
  ];
  const bgOf: Record<string, string> = { '#1d4ed8': 'rgb(29, 78, 216)', '#fef3c7': 'rgb(254, 243, 199)', '#000000': 'rgb(0, 0, 0)' };
  const link = page.getByRole('region', { name: 'Deals' }).getByRole('link').first();
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  for (const [name, bg] of expected) {
    // Tab until a card link is focused (the scroll track and arrows may come first).
    for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.matches('a[data-row-card]') ?? false)); i++) await page.keyboard.press('Tab');
    const focused = page.locator('a[data-row-card]:focus');
    await expect(focused).toHaveAccessibleName(name);
    const ring = await focused.evaluate((el) => {
      const cs = getComputedStyle(el);
      const outer = el.getBoundingClientRect();
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), offset: parseFloat(cs.outlineOffset), color: cs.outlineColor, text: cs.color, background: cs.backgroundColor, w: outer.width };
    });
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBeGreaterThanOrEqual(2);
    expect(ring.offset).toBeLessThan(0);
    expect(ring.offset).toBeGreaterThanOrEqual(-ring.w / 2);
    expect(ring.background).toBe(bgOf[bg]);
    expect(ring.color).toBe(ring.text);
    expect(contrastRatio(ring.color, ring.background)).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Tab');
  }
});

for (const kind of ['product row', 'promo rail'] as const) {
  test(`at 375 px the first ${kind} card is reachable at both edges, with no arrow over it, and the track is a named group`, async ({ owner }) => {
    const { page, api, publicKey } = owner;
    if (kind === 'product row') {
      await addProducts(api, 'Basket', 6);
      await api.saveDraft({ components: [row()] });
    } else {
      await api.saveDraft({ pages: [ABOUT], components: [rail(Array.from({ length: 6 }, (_, i) => card(`c${i}`, { link: { kind: 'page', pageId: 'about-id' } })))] });
    }
    await api.publish();
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(await storefrontUrl(api));
    await expect(cards(page)).toHaveCount(6);
    await expect(track(page)).toHaveAttribute('tabindex', '0');
    await expect(page.getByRole('group', { name: kind === 'product row' ? 'Featured products' : 'Deals' })).toHaveAttribute('data-scroll-track', '');
    expect(await reachesEdge(cards(page).first(), 'left')).toBe(true);
    expect(await reachesEdge(cards(page).first(), 'right')).toBe(true);
    await scrollToEndByTouch(track(page));
    expect(await reachesEdge(cards(page).last(), 'left')).toBe(true);
    expect(await reachesEdge(cards(page).last(), 'right')).toBe(true);
  });
}
