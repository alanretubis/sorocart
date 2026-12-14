import { openBuilderStoreMenu } from './helpers/builder';
import { openOrderDetails } from './helpers/owner-orders';
import AxeBuilder from '@axe-core/playwright';
import { expect, requireBaseUrl, seedWallet, test, withOwner } from './fixtures';
import { productInventory } from './helpers/db';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { openBuilder } from './helpers/blocks';
import { placeShopperOrder, placeShopperOrderKeepingSession, publishShop } from './helpers/shopper';
import type { Page } from '@playwright/test';
import { storefrontUrl, storeHandle } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 10 };
const card = (page: Page, number: number) => page.getByRole('article', { name: `Order #${number}` });

test('the owner sees orders placed by shoppers, newest first, with contact details', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2, { name: 'First Buyer' });
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1, { name: 'Second Buyer' });
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('article').first()).toHaveAccessibleName('Order #2');
  await expect(card(page, 2).getByText('Second Buyer')).toHaveCount(0);
  await openOrderDetails(page, 2);
  await expect(card(page, 2)).toContainText('Second Buyer');
  await openOrderDetails(page, 1);
  await expect(card(page, 2).getByText('Second Buyer')).toHaveCount(0);
  await expect(card(page, 1)).toContainText('First Buyer');
  await expect(card(page, 1)).toContainText('2 × Mug — 5.00 XLM');
  await expect(card(page, 1)).toContainText('Total: 5.00 XLM');
  await expect(card(page, 1)).toContainText('order@example.com');
  await expect(card(page, 1)).toContainText('+63 917 123 4567');
  await expect(card(page, 1)).toContainText('12 Mango St, Cebu City');
  await expect(card(page, 1).getByText('Pending')).toBeVisible();
});

test('Mark fulfilled changes the status, survives a reload and removes the actions', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  await page.goto('/orders');
  await openOrderDetails(page, 1);
  await page.getByRole('button', { name: 'Mark fulfilled: order #1' }).click();
  await expect(page.getByText('Order #1 fulfilled')).toBeVisible();
  await expect(card(page, 1).getByText('Fulfilled')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark fulfilled: order #1' })).toHaveCount(0);
  await page.reload();
  await expect(card(page, 1).getByText('Fulfilled')).toBeVisible();
  await expect(page.getByRole('button', { name: /Cancel order #1/ })).toHaveCount(0);
  expect(await productInventory(mug.id)).toBe(9);
});

test('Cancel asks first, then cancels and returns the stock; keeping the order changes nothing', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 3);
  expect(await productInventory(mug.id)).toBe(7);
  await page.goto('/orders');
  await openOrderDetails(page, 1);
  await page.getByRole('button', { name: 'Cancel order #1' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Cancel order #1?' });
  await expect(dialog).toContainText('The items go back into stock.');
  await dialog.getByRole('button', { name: 'Keep order' }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, 1).getByText('Pending')).toBeVisible();
  expect(await productInventory(mug.id)).toBe(7);
  await page.getByRole('button', { name: 'Cancel order #1' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel order', exact: true }).click();
  await expect(page.getByText('Order #1 cancelled')).toBeVisible();
  await expect(card(page, 1).getByText('Cancelled')).toBeVisible();
  expect(await productInventory(mug.id)).toBe(10);
});

test('two cancels at once: one succeeds, one gets 409, and the stock is returned once', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 4);
  expect(await productInventory(mug.id)).toBe(6);
  const results = await Promise.all([0, 1].map(() => api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } })));
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect(await productInventory(mug.id)).toBe(10);
  const again = await api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } });
  expect(again.status()).toBe(409);
  expect(await productInventory(mug.id)).toBe(10);
});

test('a fulfil and a cancel at once: exactly one wins', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const [a, b] = await Promise.all([
    api.request.patch('/api/store/orders/1', { data: { action: 'fulfill' } }),
    api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } }),
  ]);
  expect([a.status(), b.status()].sort()).toEqual([200, 409]);
  const status = (await (await api.request.get('/api/store/orders')).json()).orders[0].status;
  expect(await productInventory(mug.id)).toBe(status === 'CANCELLED' ? 10 : 8);
});

test('cancelling an order whose product was deleted still works and returns the other stock', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug, pen] = await publishShop(api, [MUG, { name: 'Pen', priceAmount: 1, inventory: 5 }]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const headers = { Origin: new URL(baseURL!).origin };
    await placed.page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId: pen.id, quantity: 2 } });
    const second = await placed.page.request.post('/api/shopper/checkout', { headers, data: { store: publicKey, name: 'N', email: 'n@example.com', phone: '+63 917 123 4567', address: '1 Main St, Cebu' } });
    expect(second.status()).toBe(201);
  } finally { await placed.close(); }
  expect((await api.request.delete(`/api/store/products/${mug.id}`)).ok()).toBe(true);
  expect(await productInventory(pen.id)).toBe(3);
  const cancelled = await api.request.patch('/api/store/orders/2', { data: { action: 'cancel' } });
  expect(cancelled.status()).toBe(200);
  expect(await productInventory(pen.id)).toBe(5);
  expect((await api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } })).status()).toBe(200);
});

test("another owner sees no orders and cannot fulfil or cancel this store's orders", async ({ owner, browser, baseURL, playwright }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
    const list = await other.api.request.get('/api/store/orders');
    expect(list.status()).toBe(200);
    expect(await list.json()).toEqual({ orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0 });
    expect((await other.api.request.patch('/api/store/orders/1', { data: { action: 'cancel' } })).status()).toBe(404);
    expect((await other.api.request.patch('/api/store/orders/1', { data: { action: 'fulfill' } })).status()).toBe(404);
  });
  expect(await productInventory(mug.id)).toBe(8);
  expect((await (await api.request.get('/api/store/orders')).json()).orders[0].status).toBe('PENDING');
});

test('a shopper without a wallet session, and an anonymous caller, get 401 from the owner routes', async ({ owner, browser, baseURL, request }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const headers = { Origin: new URL(baseURL!).origin };
    expect((await placed.page.request.get('/api/store/orders')).status()).toBe(401);
    expect((await placed.page.request.patch('/api/store/orders/1', { headers, data: { action: 'cancel' } })).status()).toBe(401);
  } finally { await placed.close(); }
  expect((await request.get('/api/store/orders')).status()).toBe(401);
  expect((await request.patch('/api/store/orders/1', { data: { action: 'cancel' } })).status()).toBe(401);
});

test('unknown actions, extra fields and bad numbers are rejected or ignored', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  const patch = (n: string, data: unknown) => api.request.patch(`/api/store/orders/${n}`, { data: data as Record<string, unknown> });
  expect((await patch('1', { action: 'reopen' })).status()).toBe(400);
  expect((await patch('1', {})).status()).toBe(400);
  expect((await patch('1', { status: 'FULFILLED' })).status()).toBe(400);
  for (const n of ['0', 'abc', '1.5', '99999999999']) expect((await patch(n, { action: 'cancel' })).status()).toBe(404);
  expect((await (await api.request.get('/api/store/orders')).json()).orders[0].status).toBe('PENDING');
  const res = await patch('1', { action: 'fulfill', status: 'CANCELLED', total: '0.01' });
  expect(res.status()).toBe(200);
  expect((await res.json()).order).toMatchObject({ status: 'FULFILLED', total: '2.50' });
});

test("the shopper's confirmation page shows the new status after the owner changes it", async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    const steps = placed.page.getByRole('list', { name: 'Order progress' }).getByRole('listitem');
    await expect(steps).toHaveText(['✓Placed (done)', 'Pay (current step)', 'Fulfilled (not yet)']);
    expect((await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'fulfill' } })).status()).toBe(200);
    await placed.page.reload();
    // Fulfilled without an online payment: Pay stays not done.
    await expect(steps).toHaveText(['✓Placed (done)', 'Pay (not yet)', '✓Fulfilled (done)']);
  } finally { await placed.close(); }
});

test('contact details with markup render as text and the list never overflows', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1, {
    name: '<img src=x onerror=alert(1)>', address: `<b>${'Very long street name '.repeat(20)}</b>`.slice(0, 480),
  });
  await page.goto('/orders');
  await openOrderDetails(page, 1);
  await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
  await expect(page.locator('main img, main b')).toHaveCount(0);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the page has no axe violations in light and dark with pending, fulfilled and cancelled orders', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  for (let i = 0; i < 3; i++) await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  expect((await api.request.patch('/api/store/orders/1', { data: { action: 'fulfill' } })).ok()).toBe(true);
  expect((await api.request.patch('/api/store/orders/2', { data: { action: 'cancel' } })).ok()).toBe(true);
  await page.goto('/orders');
  await expect(page.getByRole('article')).toHaveCount(3);
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `axe (${scheme})`).toEqual([]);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('the builder toolbar shows Orders with the pending count', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  await openBuilder(page, 1);
  await openBuilderStoreMenu(page);
  await expect(page.getByRole('link', { name: 'Orders (2)' })).toHaveAttribute('href', '/orders');
  await openBuilderStoreMenu(page);
  await page.getByRole('link', { name: 'Orders (2)' }).click();
  await expect(page).toHaveURL(/\/orders$/);
  await openOrderDetails(page, 1);
  await page.getByRole('button', { name: 'Mark fulfilled: order #1' }).click();
  await expect(card(page, 1).getByText('Fulfilled')).toBeVisible();
  await page.getByRole('link', { name: 'Back to builder' }).click();
  await openBuilderStoreMenu(page);
  await expect(page.getByRole('link', { name: 'Orders (1)' })).toBeVisible();
});

test('the filter narrows the list by status', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  for (let i = 0; i < 2; i++) await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  expect((await api.request.patch('/api/store/orders/1', { data: { action: 'fulfill' } })).ok()).toBe(true);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Pending (1)' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, 2)).toBeVisible();
  await page.getByRole('button', { name: 'Cancelled (0)' }).click();
  await expect(page.getByText('No cancelled orders.')).toBeVisible();
});

test('the signed-out page asks to connect a wallet and shows no orders', async ({ page }) => {
  await page.goto('/orders');
  await expect(page.getByText('Connect your wallet to see your orders.')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});

// Orders carry shoppers' names and addresses, so the list must never be answered from a service-worker cache.
test('the orders API is never served from a service-worker cache', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1, { address: '9 Secret Cache Lane, Cebu' });
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    await context.addCookies((await api.request.storageState()).cookies);
    await seedWallet(context, publicKey);
    const page = await context.newPage();
    await page.goto('/orders');
    await openOrderDetails(page, 1);
    await expect(page.getByText('9 Secret Cache Lane, Cebu')).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await openOrderDetails(page, 1);
    await expect(page.getByText('9 Secret Cache Lane, Cebu')).toBeVisible();
    const urls = ['/api/store/orders', '/api/store/orders/', '/api/store/orders//'];
    const online = await page.evaluate(async (list) => Promise.all(list.map(async (u) => { const r = await fetch(u); return [r.status, r.headers.get('cache-control')]; })), urls);
    expect(online.map(([s]) => s)).toEqual([200, 200, 200]);
    expect(online.map(([, c]) => c)).toEqual(Array(3).fill('private, no-store'));
    await context.setOffline(true);
    const offline = await page.evaluate(async (list) => Promise.all(list.map(async (u) => {
      try { const r = await fetch(u); return { status: r.status, body: (await r.text()).includes('Secret Cache Lane') }; } catch { return { status: 0, body: false }; }
    })), urls);
    expect(offline.filter((r) => r.status !== 0 || r.body)).toEqual([]);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/store\/orders/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});

test('a pinned order: the owner gets a directions link, and the map (and its tiles) load only on Show map', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1, { location: { lat: 10.3157, lng: 123.8854 } });
  await placeShopperOrder(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  let tiles = 0;
  page.on('request', (r) => { if (new URL(r.url()).host === 'localhost:3103') tiles++; });
  await page.goto('/orders');
  await openOrderDetails(page, 1);
  const pinned = card(page, 1);
  await expect(pinned.getByRole('link', { name: 'Open in OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=10.3157&mlon=123.8854#map=17/10.3157/123.8854');
  await expect(card(page, 2).getByRole('button', { name: 'Show map' })).toHaveCount(0);
  expect(tiles).toBe(0);
  await pinned.getByRole('button', { name: 'Show map' }).click();
  await expect(pinned.getByRole('img', { name: 'Delivery location for order #1' })).toBeVisible();
  await expect.poll(() => tiles).toBeGreaterThan(0);
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `axe with a map open (${scheme})`).toEqual([]);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
  await pinned.getByRole('button', { name: 'Hide map' }).click();
  await expect(pinned.getByRole('img', { name: 'Delivery location for order #1' })).toHaveCount(0);
});
