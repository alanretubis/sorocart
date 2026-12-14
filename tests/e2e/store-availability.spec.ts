import { expect, test } from './fixtures';
import { addBillingPolicies, removeBillingPolicies, setFirstPublishedAt, storeBillingDates, withFirstStoreTrial } from './helpers/db';
import { hero } from './helpers/blocks';
import { expectWorkerControl } from './helpers/pwa';
import { placeShopperOrderKeepingSession, publishShop } from './helpers/shopper';
import type { StoreApi } from './helpers/store';

// REQUIRED takes effect in the past and ends a month later, so at the real time (every other spec) billing is not
// required, while this spec's requests move the clock (E2E_CLOCK=1, x-sorocart-test-now) into the window.
const SWITCH = new Date('1990-01-01T00:00:00.000Z');
const IN_GRACE = '1990-01-02T00:00:00.000Z'; // a store live before the switch, in its one grace period
const AFTER_GRACE = '1990-01-31T00:00:00.000Z'; // grace (7 days by default) is over: UNAVAILABLE
const CLOCK = 'x-sorocart-test-now';
const COPY = 'This store is temporarily unavailable.';

let policies: string[] = [];
test.beforeAll(async () => {
  policies = await addBillingPolicies([
    { mode: 'REQUIRED', effectiveAt: SWITCH },
    { mode: 'OFF', effectiveAt: new Date('1990-03-01T00:00:00.000Z') },
  ]);
});
test.afterAll(async () => removeBillingPolicies(policies));

// The owner's second store (the first store is free under the default first-store setting), live before the switch.
async function secondStore(api: StoreApi, name: string): Promise<{ store: StoreApi; handle: string; productId: string }> {
  await api.saveDraft({ components: [hero('first', 'First store')] });
  const created = await api.createStore(name);
  const store = api.forStore(created.id);
  const [product] = await publishShop(store, [{ name: 'Lamp', priceAmount: 12, inventory: 5 }]);
  await setFirstPublishedAt(created.id, new Date('1989-12-01T00:00:00.000Z'));
  return { store, handle: created.handle, productId: product.id };
}

test('a store past its grace period is closed to shoppers, existing orders keep working, and publishing asks for payment', async ({ owner, browser, baseURL, viewport, isMobile, hasTouch }) => {
  test.setTimeout(90_000);
  const { store, handle, productId } = await secondStore(owner.api, 'Lamp Shop');
  const origin = new URL(baseURL!).origin;

  // Billing not required at the real time: the store is exactly as before. An order is placed now.
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, { viewport, isMobile, hasTouch }, handle, productId, 1);
  try {
    const shopper = placed.page;

    // In grace the storefront is live and takes orders.
    await placed.context.setExtraHTTPHeaders({ [CLOCK]: IN_GRACE });
    const live = await shopper.goto(`/s/${handle}`);
    expect(live?.status()).toBe(200);
    await expect(shopper.getByRole('button', { name: 'Add to cart: Lamp' })).toBeVisible();
    expect((await shopper.request.post('/api/shopper/cart/items', { headers: { Origin: origin, [CLOCK]: IN_GRACE }, data: { store: handle, productId, quantity: 1 } })).status()).toBe(200);

    // After grace: the neutral page at the store's own address, for each public page.
    await placed.context.setExtraHTTPHeaders({ [CLOCK]: AFTER_GRACE });
    for (const path of [`/s/${handle}`, `/s/${handle}/products`, `/s/${handle}/cart`, `/s/${handle}/checkout`]) {
      const res = await shopper.goto(path);
      expect(res?.status(), path).toBe(200);
      expect(res?.headers()['cache-control'], path).toContain('no-store');
      expect(res?.headers()['cache-control'], path).toContain('private');
      expect(res?.headers()['retry-after'], path).toBeUndefined();
      expect(shopper.url()).toContain(path);
      await expect(shopper.getByRole('heading', { level: 1, name: COPY })).toBeVisible();
      // The page's metadata: every robots tag says noindex.
      const robots = await shopper.locator('meta[name="robots"]').evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content')));
      expect(robots.length, path).toBeGreaterThan(0);
      for (const content of robots) expect(content, path).toMatch(/noindex/);
      expect(await shopper.locator('body').innerText()).not.toMatch(/pay|bill|subscri|invoice|trial|grace/i);
    }

    // No new orders: adding and checking out are refused with the same copy.
    const headers = { Origin: origin, [CLOCK]: AFTER_GRACE };
    const add = await shopper.request.post('/api/shopper/cart/items', { headers, data: { store: handle, productId, quantity: 1 } });
    expect(add.status()).toBe(403);
    expect(await add.json()).toEqual({ error: COPY });
    const checkout = await shopper.request.post('/api/shopper/checkout', {
      headers, data: { store: handle, name: 'A', email: 'a@example.com', phone: '+63 917 123 4567', address: '1 Main St' },
    });
    expect(checkout.status()).toBe(403);
    expect(await checkout.json()).toEqual({ error: COPY });
    const data = await shopper.request.get(`/api/store/published?store=${handle}&offline=1`, { headers });
    expect(await data.json()).toMatchObject({ layout: [], available: false });

    // The existing order: its page, the lookup, the order list and its issue thread still work.
    const orderPage = await shopper.goto(`/s/${handle}/order/${placed.number}`);
    expect(orderPage?.status()).toBe(200);
    await expect(shopper.getByRole('heading', { name: new RegExp(`Order #?${placed.number}\\b`) })).toBeVisible();
    expect((await shopper.request.get(`/api/shopper/orders/${placed.number}?store=${handle}`, { headers })).status()).toBe(200);
    expect((await shopper.request.get(`/api/shopper/orders?store=${handle}`, { headers })).status()).toBe(200);
    expect((await shopper.request.get(`/api/shopper/orders/${placed.number}/issue?store=${handle}`, { headers })).status()).toBe(200);

    // The owner cannot publish it until they pay, but can still preview it.
    const publish = await owner.page.request.post('/api/store/published', { headers: { Origin: origin, [CLOCK]: AFTER_GRACE }, data: { storeId: store.storeId } });
    expect(publish.status()).toBe(402);
    expect(await publish.json()).toEqual({ error: 'Pay for this store to publish it.', billing: { status: 'UNAVAILABLE' } });
    await owner.page.context().setExtraHTTPHeaders({ [CLOCK]: AFTER_GRACE });
    const preview = await owner.page.goto(`/s/${handle}/preview`);
    expect(preview?.status()).toBe(200);
    await expect(owner.page.getByRole('complementary', { name: 'Draft preview' })).toBeVisible();

    // Back at the real time (billing not required) the store is live again.
    await placed.context.setExtraHTTPHeaders({});
    expect((await shopper.goto(`/s/${handle}`))?.status()).toBe(200);
    await expect(shopper.getByRole('button', { name: 'Add to cart: Lamp' })).toBeVisible();
  } finally {
    await owner.page.context().setExtraHTTPHeaders({});
    await placed.close();
  }
});

test('the first publish records when the store went live; a republish keeps it', async ({ owner }) => {
  await owner.api.saveDraft({ components: [hero('h', 'Hello')] });
  const { publishedAt } = await owner.api.publish();
  const { stores } = await owner.api.listStores();
  const first = await storeBillingDates(stores[0].id);
  expect(first.firstPublishedAt?.toISOString()).toBe(publishedAt);
  await owner.api.publish();
  expect((await storeBillingDates(stores[0].id)).firstPublishedAt?.toISOString()).toBe(publishedAt);
});

test('under REQUIRED with the trial setting, a first store\'s first publish starts its trial', async ({ owner }) => {
  const DAY = 86_400_000;
  await owner.api.saveDraft({ components: [hero('h', 'Trial store')] });
  const { stores } = await owner.api.listStores();
  await withFirstStoreTrial(async (trialDays) => {
    const res = await owner.api.request.post('/api/store/published', { headers: { [CLOCK]: IN_GRACE }, data: { storeId: stores[0].id } });
    expect(res.status()).toBe(200);
    const { publishedAt } = await res.json() as { publishedAt: string };
    expect(publishedAt).toBe(IN_GRACE);
    const dates = await storeBillingDates(stores[0].id);
    expect(dates.firstPublishedAt?.toISOString()).toBe(publishedAt);
    expect(dates.trialEndsAt?.toISOString()).toBe(new Date(Date.parse(publishedAt) + trialDays * DAY).toISOString());
  });
});

test('the installed app drops its saved copy of a store that becomes unavailable', async ({ owner, browser, baseURL, viewport, isMobile, hasTouch }) => {
  test.setTimeout(60_000);
  const { handle } = await secondStore(owner.api, 'Saved Shop');
  const pwa = await browser.newContext({ baseURL, serviceWorkers: 'allow', viewport: viewport ?? undefined, isMobile, hasTouch });
  try {
    const page = await pwa.newPage();
    const path = `/s/${handle}`;
    const data = `/api/store/published?store=${handle}&offline=1`;
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Add to cart: Lamp' })).toBeVisible();
    await expectWorkerControl(page);
    await page.reload();
    const saved = () => page.evaluate((urls) => Promise.all(urls.map(async (url) => Boolean(await caches.match(url)))), [path, data]);
    await expect.poll(saved, { message: 'the visit saves the page and its data', timeout: 10_000 }).toEqual([true, true]);

    // Online, the worker asks the network: the store is unavailable, so the saved copy is not shown and is dropped.
    await pwa.setExtraHTTPHeaders({ [CLOCK]: AFTER_GRACE });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: COPY })).toBeVisible();
    await expect.poll(saved, { message: 'the saved copy is dropped', timeout: 10_000 }).toEqual([false, false]);

    // Offline later, the store is not offered from the device.
    await pwa.setOffline(true);
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(`\\b${handle}\\b`) })).toHaveCount(0);
  } finally {
    await pwa.close();
  }
});
