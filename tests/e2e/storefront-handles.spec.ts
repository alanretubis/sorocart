import { randomBytes } from 'node:crypto';
import { expect, test } from './fixtures';
import { hero, ordered } from './helpers/blocks';
import { fakeHorizon } from './helpers/fakeHorizon';
import { addToCartButton, cartLink, newShopperContext, placeShopperOrderKeepingSession, productGrid } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

// Storefronts live at /s/{handle}. These run with MAX_STORES_PER_OWNER=2 (playwright.config.ts).
const unique = (prefix: string) => `${prefix}-${randomBytes(4).toString('hex')}`;
const pathOf = (url: string) => { const u = new URL(url); return `${u.pathname}${u.search}`; };

test('an old /store/{wallet} address is a permanent redirect to the first store, keeping the path and query', async ({ owner, request }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h1', 'Redirected store')]) });
  await api.publish();
  const shop = await storefrontUrl(api);

  const res = await request.get(`/store/${publicKey}/cart?x=1`, { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers().location).toBe(`${shop}/cart?x=1`);
  expect(res.headers()['cache-control']).toMatch(/(^|, )no-store$/);

  // A wallet in the handle place, in any case, follows R3 to the first store.
  const asHandle = await request.get(`/s/${publicKey.toLowerCase()}/cart?x=1`, { maxRedirects: 0 });
  expect(asHandle.status()).toBe(308);
  expect(pathOf(new URL(asHandle.headers().location, 'http://x').toString())).toBe(`${shop}/cart?x=1`);

  // The private shopper pages at /s/{handle} are never stored by a shared cache.
  const cart = await request.get(`${shop}/cart`);
  expect(cart.status()).toBe(200);
  expect(cart.headers()['cache-control']).toBe('private, no-store');

  await page.goto(`/store/${publicKey}/cart?x=1`);
  await expect(page).toHaveURL(new RegExp(`${shop}/cart\\?x=1$`));
  await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();

  await page.goto(`/store/${publicKey}`);
  await expect(page).toHaveURL(new RegExp(`${shop}$`));
  await expect(page.getByRole('heading', { name: 'Redirected store' })).toBeVisible();
});

test('a wallet with no store, and an unknown handle, are not found', async ({ owner, page, request }) => {
  expect((await request.get(`/store/${owner.publicKey}`, { maxRedirects: 0 })).status()).toBe(404);
  const res = await page.goto('/s/unknown-handle');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
});

test('a renamed store\'s old address is a 308 to the new one, keeping the sub-path and query', async ({ owner, request }) => {
  const { page, api } = owner;
  const id = await api.saveDraft({
    components: ordered([hero('h1', 'Renamed home')]),
    pages: [{ id: 'p-about', title: 'About', slug: 'about', components: ordered([hero('h2', 'About the renamed store')]) }],
  });
  await api.publish();
  const old = await api.handle();
  const next = unique('renamed');
  const renamed = await api.request.patch(`/api/stores/${id}/handle`, { data: { handle: next } });
  expect(renamed.status()).toBe(200);

  const res = await request.get(`/s/${old}/about?ref=mail`, { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(pathOf(new URL(res.headers().location, 'http://x').toString())).toBe(`/s/${next}/about?ref=mail`);

  await page.goto(`/s/${old}/about?ref=mail`);
  await expect(page).toHaveURL(new RegExp(`/s/${next}/about\\?ref=mail$`));
  await expect(page.getByRole('heading', { name: 'About the renamed store' })).toBeVisible();
});

test('two stores of one wallet are served at their own handles; publicKey= still reads the first', async ({ owner, request }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h1', 'First store home')]) });
  await api.publish();
  const second = await api.createStore(unique('Second shop'));
  const secondApi = api.forStore(second.id);
  await secondApi.saveDraft({ components: ordered([hero('h1', 'Second store home')]) });
  await secondApi.publish();

  const legacy = await request.get('/api/store/published', { params: { publicKey } });
  expect(legacy.status()).toBe(200);
  expect(JSON.stringify((await legacy.json()).layout)).toContain('First store home');
  const byHandle = await request.get('/api/store/published', { params: { store: second.handle } });
  expect(JSON.stringify((await byHandle.json()).layout)).toContain('Second store home');

  await page.goto(`/s/${second.handle}`);
  await expect(page.getByRole('heading', { name: 'Second store home' })).toBeVisible();
  await expect(page.getByText('First store home')).toHaveCount(0);
  // The owner previews the second store's draft at its handle.
  await page.goto(`/s/${second.handle}/preview`);
  await expect(page.getByRole('heading', { name: 'Second store home' })).toBeVisible();
  await expect(page.getByText('Verify your wallet to preview this store')).toHaveCount(0);
});

test('a second store of the same wallet takes its own order #1 with its own memo, paid through the fake Horizon', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { api, publicKey } = owner;
  const firstMug = await api.addProduct({ name: 'First mug', priceAmount: 2.5, inventory: 10 });
  await api.saveDraft({ components: ordered([productGrid()]) });
  await api.publish();
  const firstHandle = await api.handle();
  const second = await api.createStore(unique('Second shop'));
  const secondApi = api.forStore(second.id);
  const secondMug = await secondApi.addProduct({ name: 'Second mug', priceAmount: 2.5, inventory: 10 });
  await secondApi.saveDraft({ components: ordered([productGrid()]) });
  await secondApi.publish();

  const first = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, firstHandle, firstMug.id, 1);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, second.handle, secondMug.id, 2);
  try {
    expect(first.number).toBe(1);
    expect(placed.number).toBe(1);
    const memoOf = async (handle: string, page = placed.page) =>
      (await (await page.request.get(`/api/shopper/orders/1/payment?store=${handle}`)).json()).payment.memo as string;
    const memo = await memoOf(second.handle);
    expect(memo).toMatch(/^SC-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
    expect(memo).not.toBe(await memoOf(firstHandle, first.page));

    await placed.page.goto(`/s/${second.handle}/order/1`);
    await expect(placed.page).toHaveURL(new RegExp(`/s/${second.handle}/order/1$`));
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5.0000000', memo, hash: randomBytes(32).toString('hex') });
    await expect(placed.page.getByRole('region', { name: 'Payment and refunds' }).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 30_000 });

    // Paid in the second store only; the first store's order #1 is still unpaid.
    const orders = async (storeId?: string) => (await (await api.request.get('/api/store/orders', { params: storeId ? { storeId } : {} })).json()).orders as { number: number; paymentStatus: string }[];
    expect((await orders(second.id)).map((o) => [o.number, o.paymentStatus])).toEqual([[1, 'PAID']]);
    expect((await orders()).map((o) => [o.number, o.paymentStatus])).toEqual([[1, 'UNPAID']]);
  } finally { await first.close(); await placed.close(); }
});

test('a guest keeps one cart per store: A, then B, then back to A still holds A\'s item', async ({ owner, browser, baseURL }, testInfo) => {
  const { api } = owner;
  await api.addProduct({ name: 'Cedar mug', priceAmount: 2.5, inventory: 10 });
  await api.saveDraft({ components: ordered([productGrid()]) });
  await api.publish();
  const firstHandle = await api.handle();
  const second = await api.createStore(unique('Second shop'));
  const secondApi = api.forStore(second.id);
  await secondApi.addProduct({ name: 'Pine bowl', priceAmount: 1.5, inventory: 10 });
  await secondApi.saveDraft({ components: ordered([productGrid()]) });
  await secondApi.publish();

  const context = await newShopperContext(browser, baseURL!, testInfo.project.use);
  try {
    const page = await context.newPage();
    await page.goto(`/s/${firstHandle}`);
    await addToCartButton(page, 'Cedar mug').click();
    await expect(cartLink(page, 1)).toBeVisible();

    await page.goto(`/s/${second.handle}`);
    await expect(cartLink(page, 0)).toBeVisible();
    await addToCartButton(page, 'Pine bowl').click();
    await expect(cartLink(page, 1)).toBeVisible();
    await addToCartButton(page, 'Pine bowl').click();
    await expect(cartLink(page, 2)).toBeVisible();

    await page.goto(`/s/${firstHandle}/cart`);
    await expect(page.getByText('Cedar mug')).toBeVisible();
    await expect(page.getByText('Pine bowl')).toHaveCount(0);
    await expect(cartLink(page, 1)).toBeVisible();

    await page.goto(`/s/${second.handle}/cart`);
    await expect(page.getByText('Pine bowl')).toBeVisible();
    await expect(page.getByText('Cedar mug')).toHaveCount(0);
  } finally { await context.close(); }
});
