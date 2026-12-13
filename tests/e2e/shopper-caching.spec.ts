import { randomUUID } from 'node:crypto';
import { expect, seedWallet, test } from './fixtures';
import { fakeGoogle } from './helpers/fakeGoogle';
import { hero, ordered } from './helpers/blocks';
import { addToCartButton, newIdentity, publishShop, signInShopper } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

// Shopper data (who is signed in, their email) must never be answered from a service-worker cache,
// under any spelling of the address. Same approach as the owner checks in wallet-ownership.spec.ts.
test('shopper session responses are never cached by the service worker', async ({ owner, browser, baseURL }) => {
  const { api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Shop front')]) });
  await api.publish();
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    await fakeGoogle.setIdentity(context.request, { sub: `sub-${randomUUID()}`, email: `${randomUUID()}@example.com`, name: 'Cache Probe' });
    const page = await context.newPage();
    await page.goto(await storefrontUrl(api));
    await page.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(page.getByText('Signed in as Cache Probe')).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByText('Signed in as Cache Probe')).toBeVisible();

    const urls = [`/api/shopper/session?store=${publicKey}`, `/api/shopper/session/?store=${publicKey}`, `/api/shopper/session//?store=${publicKey}`];
    const online = await page.evaluate(async (list) => Promise.all(list.map(async (url) => {
      const r = await fetch(url);
      return { url, status: r.status, cache: r.headers.get('cache-control'), body: (await r.text()).includes('Cache Probe') };
    })), urls);
    expect(online.map((r) => [r.status, r.body])).toEqual([[200, true], [200, true], [200, true]]);
    expect(online[0].cache).toBe('private, no-store');

    await context.setOffline(true);
    const offline = await page.evaluate(async (list) => Promise.all(list.map(async (url) => {
      try { const r = await fetch(url); return { url, status: r.status, body: (await r.text()).includes('Cache Probe') }; }
      catch { return { url, status: 0, body: false }; }
    })), urls);
    expect(offline.filter((r) => r.status !== 0 || r.body)).toEqual([]);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/shopper/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});

// Cart contents and orders carry personal details (names, addresses), so neither the API nor the
// cart, checkout, order and order-list pages may be served from a service-worker cache.
test('cart and order responses and pages are never cached by the service worker', async ({ owner, browser, baseURL }) => {
  const { api, publicKey } = owner;
  await publishShop(api, [{ name: 'Probe Mug', priceAmount: 2.5, inventory: 5 }]);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(await storefrontUrl(api));
    await addToCartButton(page, 'Probe Mug').click();
    await expect(page.getByRole('link', { name: 'Cart (1)' })).toBeVisible();
    await signInShopper(page, newIdentity('Cache Probe'));
    const origin = new URL(page.url()).origin;
    const placed = await page.request.post('/api/shopper/checkout', {
      headers: { Origin: origin }, data: { store: publicKey, name: 'Cache Probe', email: 'c@example.com', phone: '+63 917 123 4567', address: '1 Secret Lane, Cebu' },
    });
    expect(placed.status()).toBe(201);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    for (const path of ['cart', 'checkout', 'orders', 'order/1']) {
      await page.goto(`${await storefrontUrl(api)}/${path}`);
      await expect(page.getByRole('group', { name: 'Shopper account' })).toBeVisible();
    }
    await expect(page.getByText('1 Secret Lane, Cebu')).toBeVisible();

    const urls = [`/api/shopper/cart?store=${publicKey}`, `/api/shopper/cart/?store=${publicKey}`, `/api/shopper/orders/1?store=${publicKey}`, `/api/shopper/orders/1/?store=${publicKey}`,
      `/api/shopper/orders?store=${publicKey}`, `/api/shopper/orders/?store=${publicKey}`];
    const online = await page.evaluate(async (list) => Promise.all(list.map(async (url) => { const r = await fetch(url); return [r.status, r.headers.get('cache-control')]; })), urls);
    expect(online.map(([s]) => s)).toEqual(Array(6).fill(200));
    expect(online.map(([, c]) => c)).toEqual(Array(6).fill('private, no-store'));

    await context.setOffline(true);
    const offline = await page.evaluate(async (list) => Promise.all(list.map(async (url) => {
      try { const r = await fetch(url); return { status: r.status, body: (await r.text()).includes('Secret Lane') }; } catch { return { status: 0, body: false }; }
    })), urls);
    expect(offline.filter((r) => r.status !== 0 || r.body)).toEqual([]);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/shopper/.test(p) || /^\/s\/[^/]+\/(cart|checkout|orders|order)(\/|$)/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});

// Checking a code reads the shopper's cart for one store, so it is shopper data like the cart itself.
test('the discount check is never cached by the service worker', async ({ owner, browser, baseURL }) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [{ name: 'Probe Mug', priceAmount: 2.5, inventory: 5 }]);
  expect((await api.request.post('/api/store/discounts', { data: { code: 'CACHE10', kind: 'PERCENT', percent: 10 } })).status()).toBe(201);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(await storefrontUrl(api));
    await signInShopper(page, newIdentity('Cache Probe'));
    const added = await page.request.post('/api/shopper/cart/items', { headers: { Origin: new URL(page.url()).origin }, data: { store: publicKey, productId: mug.id, quantity: 2 } });
    expect(added.status()).toBe(200);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.goto(`${await storefrontUrl(api)}/checkout`);
    await page.getByLabel('Discount code').fill('cache10');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('Total: 4.50 XLM', { exact: true })).toBeVisible();

    const probe = (store: string) => page.evaluate(async (s) => {
      const r = await fetch('/api/shopper/discount', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: s, code: 'cache10' }) });
      return { status: r.status, cache: r.headers.get('cache-control'), body: (await r.text()).includes('4.50') };
    }, store);
    expect(await probe(publicKey)).toEqual({ status: 200, cache: 'private, no-store', body: true });

    await context.setOffline(true);
    const offline = await page.evaluate(async (s) => {
      try { const r = await fetch('/api/shopper/discount', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: s, code: 'cache10' }) }); return { status: r.status, body: (await r.text()).includes('4.50') }; }
      catch { return { status: 0, body: false }; }
    }, publicKey);
    expect(offline).toEqual({ status: 0, body: false });
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/shopper/.test(p) || /^\/s\/[^/]+\/checkout(\/|$)/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});

// Issue threads carry the shopper's and the store's messages, and the counts say who has written: none of them may be
// answered from a service-worker cache.
test('order issue and refund responses are never cached by the service worker', async ({ owner, browser, baseURL }) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [{ name: 'Probe Mug', priceAmount: 2.5, inventory: 5 }]);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    // One context holds both sessions, so the owner's count is fetched through the same service worker.
    await context.addCookies((await api.request.storageState()).cookies);
    await seedWallet(context, publicKey);
    const page = await context.newPage();
    await page.goto(await storefrontUrl(api));
    await signInShopper(page, newIdentity('Cache Probe'));
    const headers = { Origin: new URL(page.url()).origin };
    expect((await page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId: mug.id, quantity: 1 } })).status()).toBe(200);
    expect((await page.request.post('/api/shopper/checkout', {
      headers, data: { store: publicKey, name: 'Cache Probe', email: 'c@example.com', phone: '+63 917 123 4567', address: '1 Secret Lane, Cebu' },
    })).status()).toBe(201);
    expect((await page.request.post('/api/shopper/orders/1/issue', { headers, data: { store: publicKey, reason: 'OTHER', body: 'Secret issue words' } })).status()).toBe(201);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.goto(`${await storefrontUrl(api)}/order/1`);
    await expect(page.getByText('Secret issue words')).toBeVisible();

    const urls = [`/api/shopper/orders/1/issue?store=${publicKey}`, `/api/shopper/orders/1/issue/?store=${publicKey}`,
      `/api/shopper/issues?store=${publicKey}`, `/api/shopper/issues/?store=${publicKey}`, '/api/store/issues', '/api/store/issues/', '/api/store/orders/1/issue',
      '/api/store/orders/1/refunds', '/api/store/orders/1/refunds/', '/api/store//orders/1/refunds'];
    const online = await page.evaluate(async (list) => Promise.all(list.map(async (url) => { const r = await fetch(url); return [r.status, r.headers.get('cache-control')]; })), urls);
    expect(online.map(([s]) => s)).toEqual(Array(urls.length).fill(200));
    expect(online.map(([, c]) => c)).toEqual(Array(urls.length).fill('private, no-store'));

    await context.setOffline(true);
    const offline = await page.evaluate(async (list) => Promise.all(list.map(async (url) => {
      try { const r = await fetch(url); return { status: r.status, body: (await r.text()).includes('Secret issue') }; } catch { return { status: 0, body: false }; }
    })), urls);
    expect(offline.filter((r) => r.status !== 0 || r.body)).toEqual([]);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/(shopper|store)\/.*(?:issue|refund)/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});
