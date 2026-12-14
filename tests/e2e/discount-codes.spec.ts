import { openBuilderStoreMenu } from './helpers/builder';
import { openOrderDetails } from './helpers/owner-orders';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, requireBaseUrl, test, withOwner } from './fixtures';
import { discountUsedCount, expireDiscount, orderCount } from './helpers/db';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { fakeHorizon } from './helpers/fakeHorizon';
import { hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { addToCartButton, cartLink, expectCartHolds, newIdentity, newShopperContext, placeShopperOrderKeepingSession, publishShop, signInShopper } from './helpers/shopper';
import type { StoreApi } from './helpers/store';
import { storefrontUrl, storeHandle } from './helpers/store';

const PHONE = '+63 917 123 4567';
const ADDRESS = '12 Mango St, Cebu City';

test('two shoppers race for the last use of a code: one order gets it, the other is told it is used up', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  // Each shopper buys a different product, so the code's row is the only row both checkouts contend on:
  // without its lock both would read the code as unused and both orders would go through.
  await publishShop(api, [{ name: 'Mug', priceAmount: 9, inventory: 5 }, { name: 'Cup', priceAmount: 9, inventory: 5 }]);
  const created = await api.request.post('/api/store/discounts', { data: { code: 'LASTONE', kind: 'PERCENT', percent: 10, maxUses: 1 } });
  expect(created.status()).toBe(201);
  const origin = new URL(requireBaseUrl(baseURL)).origin;
  const contexts = await Promise.all([0, 1].map(() => newShopperContext(browser, baseURL!, testInfo.project.use)));
  try {
    const pages = await Promise.all(contexts.map((c) => c.newPage()));
    for (const [page, product] of [[pages[0], 'Mug'], [pages[1], 'Cup']] as const) {
      await page.goto(await storefrontUrl(api));
      await addToCartButton(page, product).click();
      await expect(cartLink(page, 1)).toBeVisible();
      await signInShopper(page, newIdentity());
      await expectCartHolds(page, publicKey, 1);
    }
    const body = { store: publicKey, name: 'Racer', email: 'r@example.com', phone: PHONE, address: ADDRESS, discountCode: 'lastone' };
    const results = await Promise.all(pages.map((p) => p.request.post('/api/shopper/checkout', { headers: { Origin: origin }, data: body })));
    const answers = await Promise.all(results.map(async (r) => `${r.status()} ${await r.text()}`));
    expect(results.map((r) => r.status()).sort(), answers.join(' | ')).toEqual([201, 409]);
    const loser = results.find((r) => r.status() === 409)!;
    expect(await loser.json()).toEqual({ error: 'That code has been used up.', discount: 'used-up' });
    expect(await discountUsedCount(publicKey, 'LASTONE')).toBe(1);
    expect(await orderCount(publicKey)).toBe(1);
  } finally { await Promise.all(contexts.map((c) => c.close())); }
});

const MUG = { name: 'Mug', priceAmount: 36.5, inventory: 20 };
const MINUS = '−';
const codeRows = (page: Page) => page.locator('section[aria-labelledby="discount-list-heading"] li');
const paymentCard = (page: Page) => page.getByRole('region', { name: 'Pay with Stellar' });

type Project = Parameters<typeof newShopperContext>[2];

/** A signed-in shopper whose cart holds `quantity` of the product, on the checkout page. */
async function shopperAtCheckout(browser: Parameters<typeof newShopperContext>[0], baseURL: string, use: Project, handle: string, productId: string, quantity = 1) {
  const context = await newShopperContext(browser, baseURL, use);
  const page = await context.newPage();
  await page.goto(`/s/${handle}`);
  await signInShopper(page, newIdentity());
  await addToCart(page, handle, productId, quantity);
  await page.goto(`/s/${handle}/checkout`);
  await expect(page.getByLabel('Delivery address')).toBeVisible();
  return { context, page };
}

async function addToCart(page: Page, store: string, productId: string, quantity: number): Promise<void> {
  const origin = new URL(page.url()).origin;
  const add = await page.request.post('/api/shopper/cart/items', { headers: { Origin: origin }, data: { store: store, productId, quantity } });
  expect(add.status()).toBe(200);
}

async function createCode(api: StoreApi, data: Record<string, unknown>): Promise<string> {
  const res = await api.request.post('/api/store/discounts', { data });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).discount.id as string;
}

async function apply(page: Page, code: string): Promise<void> {
  await page.getByLabel('Discount code').fill(code);
  await page.getByRole('button', { name: 'Apply' }).click();
}

test('the owner creates SUMMER10, a shopper uses it at checkout, and the order, the payment and the owner all see the discounted total', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);

  await page.goto('/discounts');
  await expect(page.getByRole('heading', { level: 1, name: 'Discounts' })).toBeVisible();
  await page.getByLabel('Code', { exact: true }).fill('summer10');
  await page.getByLabel('Percent off', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Create code' }).click();
  const row = codeRows(page).filter({ hasText: 'SUMMER10' });
  await expect(row).toBeVisible();
  await expect(row).toContainText('10% off');
  await expect(row).toContainText('Active');
  await expect(row).toContainText('Used 0');

  const { context, page: shopper } = await shopperAtCheckout(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id);
  try {
    await expect(shopper.getByText('Total: 36.50 XLM', { exact: true })).toBeVisible();
    await apply(shopper, 'summer10');
    await expect(shopper.getByText('Total: 32.85 XLM', { exact: true })).toBeVisible();
    await expect(shopper.getByText('Subtotal 36.50 XLM')).toBeVisible();
    await expect(shopper.getByText('Discount (SUMMER10)', { exact: true })).toBeVisible();
    await expect(shopper.getByText(`${MINUS}3.65 XLM`)).toBeVisible();
    await expect(shopper.getByRole('status').filter({ hasText: 'Discount (SUMMER10) applied. Total: 32.85 XLM' })).toBeAttached();

    await shopper.getByLabel('Delivery address').fill('12 Mango St, Cebu City');
    await shopper.getByLabel('Phone').fill('+63 917 123 4567');
    await shopper.getByRole('button', { name: 'Place order' }).click();
    await expect(shopper).toHaveURL(new RegExp(`${await storefrontUrl(api)}/order/1$`));
    await expect(shopper.getByText('Subtotal 36.50 XLM')).toBeVisible();
    await expect(shopper.getByText('Discount (SUMMER10)', { exact: true })).toBeVisible();
    await expect(shopper.getByText(`${MINUS}3.65 XLM`)).toBeVisible();
    await expect(shopper.getByText('Total: 32.85 XLM', { exact: true })).toBeVisible();
    await expect(paymentCard(shopper).getByText('32.85 XLM')).toBeVisible();

    const read = async () => (await (await shopper.request.get(`/api/shopper/orders/1/payment?store=${publicKey}`)).json()).payment as { memo: string; amount: string; paymentStatus: string };
    const { memo, amount } = await read();
    expect(amount).toBe('32.85');
    // The full price is not enough to be wrong about: a payment of the discounted total is what marks it paid.
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '32.8500000', memo, hash: 'd'.repeat(64) });
    await expect.poll(async () => (await read()).paymentStatus, { timeout: 60_000, intervals: [1000] }).toBe('PAID');
    await expect(shopper.getByRole('region', { name: 'Payment and refunds' }).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 30_000 });
  } finally { await context.close(); }

  await page.goto('/orders');
  await openOrderDetails(page, 1);
  const card = page.getByRole('article', { name: 'Order #1' });
  await expect(card).toContainText('Subtotal 36.50 XLM');
  await expect(card).toContainText('Discount (SUMMER10)');
  await expect(card).toContainText(`${MINUS}3.65 XLM`);
  await expect(card).toContainText('Total: 32.85 XLM');
  await expect(card.getByText('Paid', { exact: true })).toBeVisible();
  await page.goto('/discounts');
  await expect(codeRows(page).filter({ hasText: 'SUMMER10' })).toContainText('Used 1');
  expect(await discountUsedCount(publicKey, 'SUMMER10')).toBe(1);
});

test('a once-per-shopper code is refused for the same shopper again, and works again once the owner cancels the first order', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await createCode(api, { code: 'ONCE', kind: 'PERCENT', percent: 10, oncePerShopper: true });
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1, { discountCode: 'once' });
  try {
    expect(await discountUsedCount(publicKey, 'ONCE')).toBe(1);
    await addToCart(placed.page, publicKey, mug.id, 1);
    await placed.page.goto(`${await storefrontUrl(api)}/checkout`);
    await apply(placed.page, 'ONCE');
    await expect(placed.page.getByText("You've already used that code.")).toBeVisible();
    await expect(placed.page.getByText('Total: 36.50 XLM', { exact: true })).toBeVisible();

    const cancelled = await api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } });
    expect(cancelled.status()).toBe(200);
    expect(await discountUsedCount(publicKey, 'ONCE')).toBe(0);
    await placed.page.getByRole('button', { name: 'Apply' }).click();
    await expect(placed.page.getByText('Total: 32.85 XLM', { exact: true })).toBeVisible();
    await expect(placed.page.getByText("You've already used that code.")).toHaveCount(0);
  } finally { await placed.close(); }
});

test('expired, deactivated, unknown, other-asset and below-minimum codes show their messages, and Remove restores the full total', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const soon = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  await createCode(api, { code: 'EXPIRED1', kind: 'PERCENT', percent: 10, expiresAt: soon });
  await expireDiscount(publicKey, 'EXPIRED1');
  const off = await createCode(api, { code: 'SWITCHED', kind: 'PERCENT', percent: 10 });
  expect((await api.request.patch(`/api/store/discounts/${off}`, { data: { active: false } })).status()).toBe(200);
  await createCode(api, { code: 'USDCOFF', kind: 'FIXED', amount: '1', assetCode: 'USDC' });
  await createCode(api, { code: 'BIGORDER', kind: 'PERCENT', percent: 10, assetCode: 'XLM', minTotal: '100' });
  await createCode(api, { code: 'GOOD10', kind: 'PERCENT', percent: 10 });

  const { context, page } = await shopperAtCheckout(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id);
  try {
    const refused: Array<[string, string]> = [
      ['expired1', 'That code has expired.'],
      ['switched', "That code isn't valid."],
      ['nosuchcode', "That code isn't valid."],
      ['usdcoff', 'That code is for orders in USDC.'],
      ['bigorder', 'That code needs an order of at least 100.00 XLM.'],
    ];
    for (const [code, message] of refused) {
      await apply(page, code);
      await expect(page.getByRole('alert').filter({ hasText: message }), code).toBeVisible();
      await expect(page.getByText('Total: 36.50 XLM', { exact: true }), code).toBeVisible();
    }
    await apply(page, 'good10');
    await expect(page.getByText('Total: 32.85 XLM', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Total: 36.50 XLM', { exact: true })).toBeVisible();
    await expect(page.getByText('Discount (GOOD10)')).toHaveCount(0);
    await expect(page.getByLabel('Discount code')).toBeFocused();
    expect(await orderCount(publicKey)).toBe(0);
  } finally { await context.close(); }
});

test("another wallet cannot list or change this store's codes, and a shopper or an anonymous caller gets 401", async ({ owner, browser, baseURL, playwright, request }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const id = await createCode(api, { code: 'PRIVATE1', kind: 'PERCENT', percent: 10 });
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
    const list = await other.api.request.get('/api/store/discounts');
    expect(list.status()).toBe(200);
    expect(await list.json()).toEqual({ discounts: [] });
    expect((await other.api.request.patch(`/api/store/discounts/${id}`, { data: { active: false } })).status()).toBe(404);
  });
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const headers = { Origin: new URL(requireBaseUrl(baseURL)).origin };
    expect((await placed.page.request.get('/api/store/discounts')).status()).toBe(401);
    expect((await placed.page.request.post('/api/store/discounts', { headers, data: { code: 'SNEAKY1', kind: 'PERCENT', percent: 99 } })).status()).toBe(401);
    expect((await placed.page.request.patch(`/api/store/discounts/${id}`, { headers, data: { active: false } })).status()).toBe(401);
  } finally { await placed.close(); }
  expect((await request.get('/api/store/discounts')).status()).toBe(401);
  const mine = await (await api.request.get('/api/store/discounts')).json();
  expect(mine.discounts.map((d: { code: string; active: boolean }) => [d.code, d.active])).toEqual([['PRIVATE1', true]]);
});

test('the Discounts page has no axe violations in light and dark and no overflow at phone width', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await createCode(api, { code: 'L'.repeat(32), kind: 'FIXED', amount: '1.5', assetCode: 'USDC', minTotal: '20', maxUses: 5, oncePerShopper: true });
  const off = await createCode(api, { code: 'SWITCHED', kind: 'PERCENT', percent: 15 });
  expect((await api.request.patch(`/api/store/discounts/${off}`, { data: { active: false } })).status()).toBe(200);
  await createCode(api, { code: 'SUMMER10', kind: 'PERCENT', percent: 10 });
  await page.goto('/discounts');
  await expect(codeRows(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `axe (${scheme})`).toEqual([]);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await noHorizontalOverflow(page), 'overflow at 375px').toBe(true);
});

test('checkout with a code applied has no axe violations in light and dark and no overflow at phone width', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const long = `LONGCODE${'X'.repeat(24)}`;
  await createCode(api, { code: long, kind: 'PERCENT', percent: 10 });
  const { context, page } = await shopperAtCheckout(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id);
  try {
    const checkState = async (state: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(page, scheme);
        const results = await new AxeBuilder({ page }).include('section').withTags(WCAG_TAGS).analyze();
        expect(formatViolations(results.violations), `axe ${state} (${scheme})`).toEqual([]);
      }
      await setColorScheme(page, 'light');
      await page.setViewportSize({ width: 375, height: 800 });
      expect(await noHorizontalOverflow(page), `overflow ${state} at 375px`).toBe(true);
      await page.setViewportSize(testInfo.project.use.viewport ?? { width: 1280, height: 800 });
    };
    await expect(page.getByRole('button', { name: 'Apply' })).toBeVisible();
    await checkState('with the Apply row');
    await apply(page, long.toLowerCase());
    await expect(page.getByText('Total: 32.85 XLM', { exact: true })).toBeVisible();
    await expect(page.getByText(`Discount (${long})`, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 800 });
    const fits = await page.getByText(`Discount (${long})`, { exact: true }).evaluate((el) => {
      const aside = el.closest('aside')!;
      const box = el.getBoundingClientRect();
      const bounds = aside.getBoundingClientRect();
      return { asideScroll: aside.scrollWidth <= aside.clientWidth, labelInside: box.right <= bounds.right + 0.5 && box.left >= bounds.left - 0.5, asideInViewport: bounds.right <= window.innerWidth };
    });
    expect(fits, 'discount label stays inside the summary at 375px').toEqual({ asideScroll: true, labelInside: true, asideInViewport: true });
    await page.setViewportSize(testInfo.project.use.viewport ?? { width: 1280, height: 800 });
    await checkState('with a long code applied');
  } finally { await context.close(); }
});

test('the builder toolbar keeps Discounts, Orders, Products, Store settings and Start from template reachable beside the open library', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The library floats over the canvas only from 1280 px wide.');
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('a', 'Alpha')]) });
  await openBuilder(page, 1);
  await expect(page.locator('#builder-sidebar')).toBeVisible();
  await openBuilderStoreMenu(page);
  await expect(page.getByRole('link', { name: 'Discounts', exact: true })).toHaveAttribute('href', '/discounts');
  const controls = [
    page.getByRole('link', { name: 'Discounts', exact: true }),
    page.getByRole('link', { name: /^Orders/ }),
    page.getByRole('link', { name: /^Products/ }),
    page.getByRole('button', { name: 'Store settings', exact: true }),
    page.getByRole('button', { name: 'Start from template', exact: true }),
  ];
  for (const control of controls) {
    await expect(control).toBeVisible();
    await control.click({ trial: true });
  }
  await openBuilderStoreMenu(page);
  await page.getByRole('link', { name: 'Discounts', exact: true }).click();
  await expect(page).toHaveURL(/\/discounts$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Discounts' })).toBeVisible();
});
