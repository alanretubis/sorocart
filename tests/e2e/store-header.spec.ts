import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { hero, openBuilder, ordered } from './helpers/blocks';
import { openStoreSettings } from './helpers/builder';
import type { StoreApi } from './helpers/store';
import AxeBuilder from '@axe-core/playwright';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { newIdentity, shopperGroup, signInShopper } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

const HEADER_NAV = { style: 'header' as const, brand: 'Test brand', links: [] };

async function seedStore(api: StoreApi, pages: { id: string; title: string; slug: string; components: ReturnType<typeof ordered> }[] = []): Promise<void> {
  await api.addProduct({ name: 'Ceramic mug', priceAmount: 20 });
  await api.addProduct({ name: 'Steel bottle', priceAmount: 5 });
  await api.addProduct({ name: 'Mug warmer', priceAmount: 12 });
  await api.saveDraft({ components: ordered([hero('h', 'Home hero')]), pages, navigation: HEADER_NAV });
  await api.publish();
}

const search = async (page: Page, q: string, submit = true): Promise<void> => {
  const form = page.getByRole('search');
  await form.getByRole('searchbox', { name: 'Search products' }).fill(q);
  if (submit) await page.getByRole('searchbox', { name: 'Search products' }).press('Enter');
};

const cardNames = (page: Page) => page.locator('p[title]');

test('at 320px keyboard shoppers skip the header to the store content', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(await storefrontUrl(api));
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Home hero' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(main).toBeFocused();
  const search = page.getByRole('button', { name: 'Search', exact: true });
  expect((await search.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('searching from the header shows matching products', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  await search(page, 'mug');
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/products?q=mug`);
  await expect(cardNames(page)).toHaveCount(2);
  expect(await cardNames(page).allTextContents()).toEqual(expect.arrayContaining(['Ceramic mug', 'Mug warmer']));
  await expect(page.getByRole('status')).toHaveText('2 results for “mug”');
  await expect(page.getByText('Steel bottle')).toHaveCount(0);
});

test('searching from the preview stays in the preview', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`${await storefrontUrl(api)}/preview`);
  await search(page, 'mug');
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/preview/products\\?q=mug$`));
  await expect(cardNames(page)).toHaveCount(2);
  expect(await cardNames(page).allTextContents()).toEqual(expect.arrayContaining(['Ceramic mug', 'Mug warmer']));
});

test('sorting by price reorders the results', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(`${await storefrontUrl(api)}/products?q=mug`);
  await expect(cardNames(page)).toHaveCount(2);
  await page.getByLabel('Sort by').selectOption('price-asc');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/sort=price-asc/);
  await expect(cardNames(page)).toHaveText(['Mug warmer', 'Ceramic mug']);
});

test('an empty search lists every product', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  await search(page, '');
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/products\\?q=$`));
  await expect(page.getByRole('heading', { name: 'All products' })).toBeVisible();
  await expect(cardNames(page)).toHaveCount(3);
});

test('a search with markup shows it as text and runs nothing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const q = '<img src=x onerror=window.__pwned=1>';
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  await search(page, q);
  await expect(page.getByText(`No products match “${q}”.`)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
});

test('a very long query is cut to 100 characters', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  const box = page.getByRole('searchbox', { name: 'Search products' });
  await box.pressSequentially('a'.repeat(150));
  await expect(box).toHaveValue('a'.repeat(100));
  await box.press('Enter');
  await expect(page.getByRole('status')).toHaveText(`0 results for “${'a'.repeat(100)}”`);
  // A hand-made address is cut by the server side too.
  await page.goto(`${await storefrontUrl(api)}/products?q=${'b'.repeat(150)}`);
  await expect(page.getByRole('status')).toHaveText(`0 results for “${'b'.repeat(100)}”`);
});

test('an owner page called products still wins', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api, [{ id: 'pp', title: 'Products', slug: 'products', components: ordered([hero('ph', 'Owner products hero')]) }]);
  await page.goto(`${await storefrontUrl(api)}/products`);
  await expect(page.getByRole('heading', { name: 'Owner products hero' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All products' })).toHaveCount(0);
});

test('the search form is usable at any width without horizontal scroll', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('search')).toBeVisible();
  await search(page, 'bottle');
  await expect(cardNames(page)).toHaveText(['Steel bottle']);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the search box shows a visible hint', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  const box = page.getByRole('searchbox', { name: 'Search products' });
  await expect(box).toHaveAttribute('placeholder', 'Search products');
  await expect(box).toBeVisible();
});

test('the builder warns when a "products" page takes over the header search', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({
    components: ordered([hero('h', 'Home hero')]),
    pages: [{ id: 'pp', title: 'Our products', slug: 'products', components: [] }],
    navigation: HEADER_NAV,
  });
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Navigation');
  const note = page.getByRole('note').filter({ hasText: 'Our products' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('opens that page instead of the search results');
  // Switching to the navbar style removes the warning.
  await page.getByRole('radiogroup', { name: 'Navigation style' }).getByText('Navbar', { exact: true }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Our products' })).toHaveCount(0);
});

// The shopper's controls live in the header's top bar: beside the search on a wide screen, under it on a phone,
// never on top of it, and never pushing the page sideways.
test("the shopper's controls sit in the header's top bar and never cover the search", async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  const nav = page.getByRole('navigation', { name: 'Store navigation' });
  const overlaps = async () => {
    const s = (await page.getByRole('search').boundingBox())!;
    const g = (await shopperGroup(page).boundingBox())!;
    return !(g.x + g.width <= s.x || g.x >= s.x + s.width || g.y + g.height <= s.y || g.y >= s.y + s.height);
  };
  await expect(nav.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(await overlaps()).toBe(false);
  expect(await noHorizontalOverflow(page)).toBe(true);

  await signInShopper(page, newIdentity('Alexandra Shopper With A Long Name'));
  const account = nav.getByRole('button', { name: 'Account: Alexandra Shopper With A Long Name' });
  await expect(account).toHaveAttribute('aria-expanded', 'false');
  // From lg My orders is a button of its own; on a phone it is only in the account panel.
  if (page.viewportSize()!.width >= 1024) await expect(nav.getByRole('link', { name: 'My orders' })).toBeVisible();
  else await expect(nav.getByRole('link', { name: 'My orders' })).toBeHidden();
  await account.click();
  await expect(account).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByText('Signed in as Alexandra Shopper With A Long Name')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: 'Sign out' })).toBeHidden();
  await expect(account).toBeFocused();
  for (const width of [1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await overlaps(), `overlap at ${width}`).toBe(false);
    expect(await noHorizontalOverflow(page), `overflow at ${width}`).toBe(true);
  }
  await account.click(); // scan the open panel too
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const results = await new AxeBuilder({ page }).include('nav').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), scheme).toEqual([]);
  }
});

test('with a sidebar the shopper controls stay at the top of the page, outside the navigation', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Home hero')]), navigation: { style: 'sidebar', brand: 'Side brand', links: [] } });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(shopperGroup(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Store navigation' }).getByRole('group', { name: 'Shopper account' })).toHaveCount(0);
});

test('the account panel leads to My orders and signs out, and closes on a click elsewhere', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedStore(api);
  await page.goto(await storefrontUrl(api));
  await signInShopper(page, newIdentity('Panel Shopper'));
  const nav = page.getByRole('navigation', { name: 'Store navigation' });
  const account = nav.getByRole('button', { name: 'Account: Panel Shopper' });
  await account.click();
  await page.getByRole('heading', { name: 'Home hero' }).click();
  await expect(account).toHaveAttribute('aria-expanded', 'false');
  await account.click();
  await nav.locator(`[id="${await account.getAttribute('aria-controls')}"]`).getByRole('link', { name: 'My orders' }).click();
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/orders$`));
  await nav.getByRole('button', { name: 'Account: Panel Shopper' }).click();
  await nav.getByRole('button', { name: 'Sign out' }).click();
  await expect(nav.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
});
