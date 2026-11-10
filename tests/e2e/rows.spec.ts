import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { hero, openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';
import type { ProductDTO } from '../../src/types/product';
import type { ProductRowProps, StoreComponent } from '../../src/types/store';

/** Opens a block's settings; a block just added from the palette may already have them open. */
async function openSettings(page: Page, name: string): Promise<void> {
  const edit = page.getByRole('button', { name: `Edit ${name} block` });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await edit.click();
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

test('a product row shows all products, then a picked selection in pick order, after publishing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [one, two, three] = (await addProducts(api, 'Lamp', 3)).map((p) => p.name);
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Product Row' }).click();
  await openSettings(page, 'product row');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(`/store/${publicKey}`);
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

  await page.goto(`/store/${publicKey}`);
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText(three);
  await expect(cards(page).nth(1)).toContainText(one);
});

test('deleting a picked product leaves the others and no error', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [a, b, c] = await addProducts(api, 'Chair', 3);
  await api.saveDraft({ components: ordered([hero('h', 'Welcome'), row({ source: 'picked', productIds: [b.id, a.id, c.id] })]) });
  await api.publish();

  await page.goto(`/store/${publicKey}`);
  await expect(cards(page)).toHaveCount(3);

  const res = await page.request.delete(`/api/store/products/${a.id}`);
  expect(res.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Featured products' })).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText(b.name);
  await expect(cards(page).nth(1)).toContainText(c.name);
  await expect(page.getByText(/unknown component|something went wrong|error/i)).toHaveCount(0);

  // With every pick gone the block, and its heading, disappear.
  for (const p of [b, c]) expect((await page.request.delete(`/api/store/products/${p.id}`)).ok()).toBe(true);
  await page.reload();
  // Wait for another block to render, so the row's absence is not just an unrendered page.
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await expect(page.getByText(/Loading (store|products)\.\.\./)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Featured products' })).toHaveCount(0);
});

test('the row scrolls with the buttons and the page does not scroll sideways at 375 and 1280 px', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await addProducts(api, 'Rug', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/store/${publicKey}`);
    await expect(cards(page)).toHaveCount(12);
    const left = page.getByRole('button', { name: 'Scroll left' });
    const right = page.getByRole('button', { name: 'Scroll right' });
    await expect(right).toBeVisible();
    await expect(left).toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);

    await right.click();
    await expect.poll(() => scrollLeft(track(page))).toBeGreaterThan(100);
    await expect(left).not.toHaveAttribute('aria-disabled', 'true');
    expect(await noHorizontalOverflow(page)).toBe(true);

    for (let i = 0; i < 12 && (await right.getAttribute('aria-disabled')) !== 'true'; i++) {
      await right.click();
      await page.waitForTimeout(100);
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

  await page.goto(`/store/${publicKey}`);
  const link = page.getByRole('link', { name: 'See all' });
  await expect(link).toHaveAttribute('href', `/store/${publicKey}/products`);
  await link.click();
  await expect(page).toHaveURL(`/store/${publicKey}/products`);
  await expect(page.getByText(a.name, { exact: true })).toBeVisible();
});

test('the row is a labelled region that Tab reaches and the arrow keys scroll, with no axe violations', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await addProducts(api, 'Pot', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  await page.goto(`/store/${publicKey}`);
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
  await addProducts(api, 'Mug', 12);
  await api.saveDraft({ components: [row()] });
  await api.publish();

  await page.goto(`/store/${publicKey}`);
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
    await right.click();
    await page.waitForTimeout(100);
  }
  await expect(right).toHaveAttribute('aria-disabled', 'true');
  expect(await reaches(cards(page).last(), 'right')).toBe(true);
});
