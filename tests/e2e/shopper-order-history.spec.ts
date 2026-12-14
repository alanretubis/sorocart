import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fakeHorizon } from './helpers/fakeHorizon';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { DEFAULT_CONTACT, placeShopperOrderKeepingSession, publishShop, shopperGroup } from './helpers/shopper';
import type { PlacedOrder } from './helpers/shopper';
import { storefrontUrl, storeHandle } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 50 };
const ordersList = (page: Page) => page.getByRole('list', { name: 'Your orders' });
const row = (page: Page, number: number) => ordersList(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name: `Order #${number}`, exact: true }) });
const filters = (page: Page) => page.getByRole('group', { name: 'Filter orders' });

// Another order by the same signed-in shopper, by request.
async function orderAgain(placed: PlacedOrder, publicKey: string, productId: string, quantity: number): Promise<number> {
  const headers = { Origin: new URL(placed.page.url()).origin };
  expect((await placed.page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId, quantity } })).status()).toBe(200);
  const res = await placed.page.request.post('/api/shopper/checkout', { headers, data: { store: publicKey, ...DEFAULT_CONTACT } });
  expect(res.status()).toBe(201);
  return (await res.json()).number;
}

test('a shopper sees each order labelled, filters them, and pays one from the list', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const toFulfil = placed.number;
    const toCancel = await orderAgain(placed, publicKey, mug.id, 1);
    const toPayOnChain = await orderAgain(placed, publicKey, mug.id, 2);
    const unpaid = await orderAgain(placed, publicKey, mug.id, 3);
    expect((await api.request.patch(`/api/store/orders/${toFulfil}`, { data: { action: 'fulfill' } })).status()).toBe(200);
    expect((await api.request.patch(`/api/store/orders/${toCancel}`, { data: { action: 'cancel' } })).status()).toBe(200);
    const pay = await placed.page.request.get(`/api/shopper/orders/${toPayOnChain}/payment?store=${publicKey}`);
    const { memo } = (await pay.json()).payment as { memo: string };
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5.0000000', memo });

    const { page } = placed;
    await page.goto(await storefrontUrl(api));
    await shopperGroup(page).getByRole('link', { name: 'My orders' }).click();
    await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/orders$`));
    await expect(page.getByRole('heading', { level: 1, name: 'My orders' })).toBeVisible();
    // The list records arrived payments before reading (throttled), so the paid order turns over within a few loads.
    await expect(async () => {
      await page.reload();
      await expect(row(page, toPayOnChain)).toContainText('Paid, being prepared', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    await expect(ordersList(page).getByRole('heading')).toHaveText([`Order #${unpaid}`, `Order #${toPayOnChain}`, `Order #${toCancel}`, `Order #${toFulfil}`]);
    await expect(row(page, unpaid)).toContainText('To pay');
    await expect(row(page, unpaid)).toContainText('3 × Mug');
    await expect(row(page, unpaid)).toContainText('7.50 XLM');
    await expect(row(page, toCancel)).toContainText('Cancelled');
    await expect(row(page, toFulfil)).toContainText('Fulfilled');
    await expect(filters(page).getByRole('button')).toHaveText(['All (4)', 'To pay (1)', 'In progress (1)', 'Completed (1)', 'Cancelled (1)']);

    await filters(page).getByRole('button', { name: 'To pay (1)' }).click();
    await expect(ordersList(page).getByRole('listitem')).toHaveCount(1);
    await page.getByRole('link', { name: `Pay now for order #${unpaid}` }).click();
    await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/order/${unpaid}$`));
    await expect(page.getByRole('region', { name: 'Pay with Stellar' })).toBeVisible();
  } finally { await placed.close(); }
});

test("another shopper sees only their own orders, and a signed-out visitor is asked to sign in", async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const first = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  const second = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await second.page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(ordersList(second.page).getByRole('listitem')).toHaveCount(1);
    await expect(row(second.page, second.number)).toContainText('2 × Mug');
    await expect(row(second.page, first.number)).toHaveCount(0);
    const api2 = await second.page.request.get(`/api/shopper/orders?store=${publicKey}`);
    expect(((await api2.json()).orders as { number: number }[]).map((o) => o.number)).toEqual([second.number]);

    await page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(page.getByText('Sign in to see your orders.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Your orders' })).toHaveCount(0);
    await expect(shopperGroup(page).getByRole('link', { name: 'My orders' })).toHaveCount(0);
    expect((await page.request.get(`/api/shopper/orders?store=${publicKey}`)).status()).toBe(401);
  } finally { await first.close(); await second.close(); }
});

test('a long product name and many items never overflow, and the summary says how many more', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const long = 'Extraordinarily long artisanal hand-thrown stoneware coffee mug with a speckled glaze and a reinforced handle '.slice(0, 120);
  const products = await publishShop(api, [{ name: long, priceAmount: 1, inventory: 10 }, ...['B', 'C', 'D', 'E'].map((n) => ({ name: `Item ${n}`, priceAmount: 1, inventory: 10 }))]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), products[0].id, 1);
  try {
    // The first order holds only the long item; put all five in one more order.
    const headers = { Origin: new URL(placed.page.url()).origin };
    for (const p of products) expect((await placed.page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId: p.id, quantity: 1 } })).status()).toBe(200);
    const res = await placed.page.request.post('/api/shopper/checkout', { headers, data: { store: publicKey, ...DEFAULT_CONTACT } });
    expect(res.status(), await res.text()).toBe(201);
    const { number } = await res.json();
    const { page } = placed;
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(row(page, number).getByText(/^1 × Extraordinarily.* and 3 more$/)).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
  } finally { await placed.close(); }
});

test('the order list has no axe violations in light and dark', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    await orderAgain(placed, publicKey, mug.id, 1);
    expect((await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'cancel' } })).status()).toBe(200);
    const { page } = placed;
    await page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(ordersList(page).getByRole('listitem')).toHaveCount(2);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      const results = await new AxeBuilder({ page }).include('section').withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), scheme).toEqual([]);
      expect(await noHorizontalOverflow(page)).toBe(true);
    }
  } finally { await placed.close(); }
});
