import AxeBuilder from '@axe-core/playwright';
import { expect, requireBaseUrl, test, withOwner } from './fixtures';
import { orderCount, productInventory } from './helpers/db';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import { addToCartButton, cartLink, newIdentity, newShopperContext, publishShop, shopperGroup, signInShopper } from './helpers/shopper';
import type { Page } from '@playwright/test';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 5 };
const PHONE = '+63 917 123 4567';
const ADDRESS = '12 Mango St, Cebu City';

async function fillDetails(page: Page, over: { name?: string; phone?: string; address?: string } = {}) {
  if (over.name !== undefined) await page.getByLabel('Name').fill(over.name);
  await page.getByLabel('Phone').fill(over.phone ?? PHONE);
  await page.getByLabel('Delivery address').fill(over.address ?? ADDRESS);
}

test('a signed-in shopper checks out, sees Order #1 Pending, and stock drops', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 2)).toBeVisible();
  await signInShopper(page, newIdentity('Sam Shopper'));
  await page.goto(`/store/${publicKey}/checkout`);
  await expect(page.getByLabel('Name')).toHaveValue('Sam Shopper');
  await expect(page.getByText('Total: 5.00 XLM')).toBeVisible();
  await fillDetails(page);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}/order/1$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Order #1 placed' })).toBeVisible();
  await expect(page.getByText('Status: Pending')).toBeVisible();
  await expect(page.getByText('Total: 5.00 XLM')).toBeVisible();
  await expect(page.getByText(ADDRESS)).toBeVisible();
  expect(await productInventory(mug.id)).toBe(3);
  expect(await orderCount(publicKey)).toBe(1);
  await page.goto(`/store/${publicKey}`);
  await expect(cartLink(page, 0)).toBeVisible();
});

test('invalid details show field errors and create no order', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await signInShopper(page, newIdentity());
  await page.goto(`/store/${publicKey}/checkout`);
  await page.getByLabel('Name').fill('');
  await page.getByLabel('Phone').fill('abc');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText('Enter your name.')).toBeVisible();
  await expect(page.getByText('Enter a valid phone number.')).toBeVisible();
  await expect(page.getByText('Enter your delivery address.')).toBeVisible();
  expect(await orderCount(publicKey)).toBe(0);
  expect(await productInventory(mug.id)).toBe(5);
});

test('a signed-out shopper is asked to sign in at checkout and comes back to it', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await page.goto(`/store/${publicKey}/checkout`);
  await expect(page.getByText('Sign in to check out.')).toBeVisible();
  await expect(page.getByLabel('Delivery address')).toHaveCount(0);
  await signInShopper(page, newIdentity());
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}/checkout$`));
  await expect(page.getByLabel('Delivery address')).toBeVisible();
  await expect(page.getByText('Total: 2.50 XLM')).toBeVisible();
});

test('two shoppers race for the last unit: exactly one order, stock never goes negative', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [last] = await publishShop(api, [{ name: 'Last one', priceAmount: 9, inventory: 1 }]);
  const origin = new URL(requireBaseUrl(baseURL)).origin;
  const contexts = await Promise.all([0, 1].map(() => newShopperContext(browser, baseURL!, testInfo.project.use)));
  try {
    const pages = await Promise.all(contexts.map((c) => c.newPage()));
    for (const page of pages) {
      await page.goto(`/store/${publicKey}`);
      await addToCartButton(page, 'Last one').click();
      await expect(cartLink(page, 1)).toBeVisible();
      await signInShopper(page, newIdentity());
    }
    const body = { store: publicKey, name: 'Racer', email: 'r@example.com', phone: PHONE, address: ADDRESS };
    const results = await Promise.all(pages.map((p) => p.request.post('/api/shopper/checkout', { headers: { Origin: origin }, data: body })));
    expect(results.map((r) => r.status()).sort()).toEqual([201, 409]);
    const loser = results.find((r) => r.status() === 409)!;
    expect((await loser.json()).error).toMatch(/no longer available|changed/);
    expect(await productInventory(last.id)).toBe(0);
    expect(await orderCount(publicKey)).toBe(1);
  } finally { await Promise.all(contexts.map((c) => c.close())); }
});

test("a shopper cannot read another shopper's order or another store's order by number", async ({ owner, browser, baseURL, playwright }, testInfo) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await signInShopper(page, newIdentity('Ann'));
  await page.goto(`/store/${publicKey}/checkout`);
  await fillDetails(page);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order\/1$/);
  const get = (p: Page, key: string) => p.request.get(`/api/shopper/orders/1?store=${key}`);
  expect((await get(page, publicKey)).status()).toBe(200);

  const bobCtx = await newShopperContext(browser, baseURL!, testInfo.project.use);
  try {
    const bob = await bobCtx.newPage();
    await bob.goto(`/store/${publicKey}`);
    await signInShopper(bob, newIdentity('Bob'));
    expect((await get(bob, publicKey)).status()).toBe(404);
    await bob.goto(`/store/${publicKey}/order/1`);
    await expect(bob.getByText("We couldn't find that order.")).toBeVisible();
  } finally { await bobCtx.close(); }

  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (second) => {
    await publishShop(second.api, [MUG]);
    expect((await get(page, second.publicKey)).status()).toBe(404);
  });
});

test('a tampered price, total or status in the requests is ignored', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await signInShopper(page, newIdentity());
  const headers = { Origin: new URL(page.url()).origin };
  const add = await page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId: mug.id, quantity: 2, price: 0.01, unitPrice: '0.01', total: '0.02' } });
  expect((await add.json()).cart.total).toBe('5.00');
  const placed = await page.request.post('/api/shopper/checkout', { headers, data: { store: publicKey, name: 'T', email: 't@example.com', phone: PHONE, address: ADDRESS, total: '0.01', status: 'FULFILLED', price: 0.01 } });
  expect(placed.status()).toBe(201);
  const order = (await (await page.request.get(`/api/shopper/orders/1?store=${publicKey}`)).json()).order;
  expect(order).toMatchObject({ status: 'PENDING', total: '5.00' });
});

test('contact details with markup render as text on the confirmation page', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await signInShopper(page, newIdentity());
  await page.goto(`/store/${publicKey}/checkout`);
  await fillDetails(page, { name: '<img src=x onerror=alert(1)>', address: '<b>1 Main St</b>' });
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Order #1 placed' })).toBeVisible();
  await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
  await expect(page.getByText('<b>1 Main St</b>')).toBeVisible();
  // The contact details are the only part under test; the payment panel legitimately holds a QR image.
  await expect(page.locator('section dl img, section dl b')).toHaveCount(0);
});

test('cart, checkout and confirmation pages have no axe violations in light and dark and never overflow', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  await page.goto(`/store/${publicKey}`);
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  const scan = async (label: string) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const results = await new AxeBuilder({ page }).include('section').withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), `${label} (${scheme})`).toEqual([]);
      expect(await noHorizontalOverflow(page), `${label} overflow`).toBe(true);
    }
  };
  await page.goto(`/store/${publicKey}/cart`);
  await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();
  await scan('cart');
  await page.goto(`/store/${publicKey}/checkout`);
  await expect(page.getByText('Sign in to check out.')).toBeVisible();
  await scan('checkout signed out');
  await signInShopper(page, newIdentity());
  await expect(page.getByLabel('Delivery address')).toBeVisible();
  await scan('checkout form');
  await fillDetails(page);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Order #1 placed' })).toBeVisible();
  await scan('order');
  await expect(shopperGroup(page)).toBeVisible();
});
