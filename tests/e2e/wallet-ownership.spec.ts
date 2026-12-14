import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { APIResponse } from '@playwright/test';
import { test, expect, requireBaseUrl, seedWallet, withOwner } from './fixtures';
import { deleteOwner, expireOwnerSessions } from './helpers/db';
import { installHana, installWallet, installXBull } from './helpers/wallet';
import { hero } from './helpers/blocks';
import { closeStoreSettings, openStoreSettings } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';
import { expectWorkerControl } from './helpers/pwa';
import { shortAddress } from '../../src/lib/shortAddress';
import { DEFAULT_THEME } from '../../src/lib/themePresets';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { storefrontUrl } from './helpers/store';

test('forged localStorage does not unlock private requests or the builder', async ({ context, owner, baseURL }) => {
  // Use a fresh context: the owner fixture's page has real authenticated cookies.
  const fresh = await context.browser()!.newContext({ baseURL: requireBaseUrl(baseURL) });
  try {
    await seedWallet(fresh, owner.publicKey);
    const forged = await fresh.newPage();
    const privateReads: string[] = [];
    forged.on('request', (request) => { if (request.url().includes('/api/store/layout')) privateReads.push(request.url()); });
    await forged.goto('/');
    await expect(forged.getByRole('heading', { name: 'Build your own online store in minutes' })).toBeVisible();
    expect(privateReads).toEqual([]);
    expect((await fresh.request.get(`/api/store/layout?publicKey=${owner.publicKey}`)).status()).toBe(401);
  } finally { await fresh.close(); }
});

for (const name of ['Hana', 'xBull'] as const) {
  test(`merchants can choose ${name} and sign in with their Stellar address`, async ({ page }) => {
    const key = Keypair.random();
    try {
      await installHana(page, key);
      await installXBull(page, key);
      await page.goto('/');
      await page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }).click();
      const chooser = page.getByRole('dialog', { name: 'Connect a Stellar wallet' });
      await expect(chooser.getByRole('button', { name: /^Connect with/ })).toHaveText(['Connect with Varial', 'Connect with Hana', 'Connect with xBull']);
      await chooser.getByRole('button', { name: `Connect with ${name}` }).click();
      await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('banner').getByRole('button', { name: shortAddress(key.publicKey()) })).toBeVisible();
      expect((await (await page.request.get('/api/auth/session')).json()).publicKey).toBe(key.publicKey());
    } finally { await deleteOwner(key.publicKey()); }
  });
}

test('another owner cannot read drafts/counts, edit products or publish a store', async ({ owner, playwright, baseURL }) => {
  const storeId = await owner.api.saveDraft({ components: [hero('private', 'Unpublished private title')] });
  const product = await owner.api.addProduct({ name: 'Original product' });
  const notFound = async (response: APIResponse) => {
    expect(response.status()).toBe(404);
    expect((await response.json()).error).toBe('Store not found.');
  };
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
    // The owner's real storeId, from another wallet: the same 404 as an unknown store.
    for (const route of ['layout', 'contact', 'newsletter']) {
      await notFound(await other.api.request.get(`/api/store/${route}?storeId=${storeId}`));
    }
    await notFound(await other.api.request.post('/api/store/layout', { data: { storeId, layout: [], theme: {} } }));
    await notFound(await other.api.request.post('/api/store/published', { data: { storeId } }));
    // A legacy publicKey naming the owner is ignored: the request is about the caller's own (empty) store.
    const legacyRead = await other.api.request.get(`/api/store/layout?publicKey=${owner.publicKey}`);
    expect(legacyRead.status()).toBe(200);
    expect(await legacyRead.text()).not.toContain('Unpublished private title');
    expect((await other.api.request.post('/api/store/layout', { data: { publicKey: owner.publicKey, layout: [], theme: {} } })).ok()).toBe(true);
    expect((await other.api.request.post('/api/store/published', { data: { publicKey: owner.publicKey } })).ok()).toBe(false);
    expect((await other.api.request.patch(`/api/store/products/${product.id}`, { data: { name: 'Stolen' } })).status()).toBe(404);
    expect((await other.api.request.delete(`/api/store/products/${product.id}`)).status()).toBe(404);
  });
  expect((await owner.api.readDraft()).components[0]).toHaveProperty('props.title', 'Unpublished private title');
  const catalog = await owner.api.request.get(`/api/store/products?publicKey=${owner.publicKey}`);
  expect((await catalog.json()).products[0].name).toBe('Original product');
  expect((await owner.api.readPublic()).publishedAt).toBeNull();
});

test('anonymous shoppers browse published stores and use public forms, but previews stay private', async ({ owner, browser, baseURL, request }) => {
  await owner.api.saveDraft({ components: [hero('public', 'Public store title')] });
  await owner.api.publish();
  const fresh = await browser.newContext({ baseURL });
  try {
    const shopper = await fresh.newPage();
    await shopper.goto(await storefrontUrl(owner.api));
    await expect(shopper.getByRole('heading', { name: 'Public store title' })).toBeVisible();
    await shopper.goto(`${await storefrontUrl(owner.api)}/preview`);
    await expect(shopper.getByRole('heading', { name: 'Verify your wallet to preview this store' })).toBeVisible();
    await expect(shopper.getByText('Public store title')).toHaveCount(0);
    expect((await request.post('/api/store/contact', { data: { publicKey: owner.publicKey, name: 'Shopper', email: 'shopper@example.com', message: 'Hello' } })).status()).toBe(201);
    expect((await request.post('/api/store/newsletter', { data: { publicKey: owner.publicKey, email: 'shopper@example.com' } })).status()).toBe(201);
    expect((await request.get(`/api/store/contact?publicKey=${owner.publicKey}`)).status()).toBe(401);
    expect((await request.get(`/api/store/newsletter?publicKey=${owner.publicKey}`)).status()).toBe(401);
    expect(formatViolations(await unexpectedViolations(shopper, 'preview', KNOWN_EXCEPTIONS))).toEqual([]);
  } finally { await fresh.close(); }
});

test('challenge replay, browser injection and foreign-origin requests fail with real database state', async ({ request, playwright, baseURL }) => {
  const key = Keypair.random();
  try {
    const issued = await request.post('/api/auth/challenge', { data: { publicKey: key.publicKey() } });
    const challenge = await issued.json() as { id: string; message: string };
    const signature = Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${challenge.message}`).digest())).toString('base64');
    const proof = { id: challenge.id, signature };
    const foreign = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(requireBaseUrl(baseURL)).origin } });
    try { expect((await foreign.post('/api/auth/verify', { data: proof })).status()).toBe(400); } finally { await foreign.dispose(); }
    const verified = await Promise.all([request.post('/api/auth/verify', { data: proof }), request.post('/api/auth/verify', { data: proof })]);
    expect(verified.map((r) => r.status()).sort()).toEqual([200, 400]);
    expect((await request.post('/api/auth/logout', { headers: { Origin: 'https://evil.example' }, data: {} })).status()).toBe(403);
    const session = await request.get('/api/auth/session');
    expect(session.headers()['cache-control']).toContain('no-store');
    expect((await session.json()).publicKey).toBe(key.publicKey());
    expect((await request.post('/api/auth/logout', { data: {} })).status()).toBe(200);
    expect((await (await request.get('/api/auth/session')).json()).publicKey).toBeNull();
  } finally { await deleteOwner(key.publicKey()); }
});

test('wallet rejection can be retried; a verified session survives reload and logout revokes it', async ({ page, baseURL }) => {
  const key = Keypair.random();
  try {
    await installWallet(page, key, true);
    await page.goto('/');
    const connect = page.getByRole('banner').getByRole('button', { name: 'Connect wallet' });
    await connect.click();
    await expect(page.getByRole('banner').getByRole('alert')).toContainText('rejected');
    await expect(connect).toBeEnabled();
    await connect.click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    const cookie = (await page.context().cookies(requireBaseUrl(baseURL))).find((c) => c.name === 'sorocart-session');
    expect(cookie?.httpOnly).toBe(true); expect(cookie?.sameSite).toBe('Strict');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.getByRole('button', { name: shortAddress(key.publicKey()) }).click();
    await page.getByRole('menuitem', { name: 'Disconnect' }).click();
    await expect(page.getByRole('heading', { name: 'Build your own online store in minutes' })).toBeVisible();
    expect((await (await page.request.get('/api/auth/session')).json()).publicKey).toBeNull();
  } finally { await deleteOwner(key.publicKey()); }
});

test('expired saves preserve edits and verification requires an explicit save retry', async ({ page, baseURL }) => {
  const key = Keypair.random(); const headers = { Origin: new URL(requireBaseUrl(baseURL)).origin };
  try {
    await installWallet(page, key);
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }).click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    expect((await page.request.post('/api/store/layout', { headers, data: { publicKey: key.publicKey(), layout: [hero('keep', 'Keep my draft')], theme: DEFAULT_THEME } })).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    await expireOwnerSessions(key.publicKey());
    await openStoreSettings(page, 'Identity');
    await page.getByLabel('Primary Color', { exact: true }).fill('#123456');
    await closeStoreSettings(page);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('banner').getByRole('alert')).toContainText('session expired');
    await page.getByRole('button', { name: shortAddress(key.publicKey()) }).click();
    const verify = page.getByRole('menuitem', { name: 'Verify wallet' });
    await verify.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('banner').getByRole('alert')).toHaveCount(0);
    await openStoreSettings(page, 'Identity');
    await expect(page.getByLabel('Primary Color', { exact: true })).toHaveValue('#123456');
    await closeStoreSettings(page);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(async () => (await (await page.request.get(`/api/store/layout?publicKey=${key.publicKey()}`)).json()).theme.primaryColor).toBe('#123456');
    expect(await noHorizontalOverflow(page)).toBe(true);
  } finally { await deleteOwner(key.publicKey()); }
});

test('switching wallets revokes prior authority and clears the prior private draft', async ({ page, baseURL }) => {
  const first = Keypair.random(); const second = Keypair.random();
  const headers = { Origin: new URL(requireBaseUrl(baseURL)).origin };
  try {
    const wallet = await installWallet(page, first);
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }).click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    const saved = await page.request.post('/api/store/layout', { headers, data: { layout: [hero('first', 'First wallet private title')], theme: DEFAULT_THEME } });
    const firstStoreId = (await saved.json() as { storeId: string }).storeId;
    await page.reload();
    await expect(page.getByText('First wallet private title', { exact: true })).toBeVisible();
    const oldCookies = await page.context().cookies();
    wallet.switchTo(second);
    await page.getByRole('button', { name: shortAddress(first.publicKey()) }).click();
    await page.getByRole('menuitem', { name: 'Switch wallet' }).click();
    await expect(page.getByRole('button', { name: shortAddress(second.publicKey()) })).toBeVisible();
    await expect(page.getByText('First wallet private title', { exact: true })).toHaveCount(0);
    const byId = await page.request.get(`/api/store/layout?storeId=${firstStoreId}`);
    expect(byId.status()).toBe(404);
    expect((await byId.json()).error).toBe('Store not found.');
    const legacy = await page.request.get(`/api/store/layout?publicKey=${first.publicKey()}`);
    expect(await legacy.text()).not.toContain('First wallet private title');
    const prior = oldCookies.find((cookie) => cookie.name === 'sorocart-session')!;
    const old = await page.request.get('/api/auth/session', { headers: { Cookie: `${prior.name}=${prior.value}` } });
    expect((await old.json()).publicKey).toBeNull();
  } finally { await deleteOwner(first.publicKey()); await deleteOwner(second.publicKey()); }
});

test('private drafts are not served offline from service-worker caches after logout', async ({ owner, browser, baseURL }) => {
  await owner.api.saveDraft({ components: [hero('secret', 'Private cached title')] });
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    await context.addCookies((await owner.api.request.storageState()).cookies);
    const page = await context.newPage();
    await page.goto(`${await storefrontUrl(owner.api)}/preview`);
    await expect(page.getByRole('heading', { name: 'Private cached title' })).toBeVisible();
    // Wait for the production worker before fetching and checking the private page again.
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Private cached title' })).toBeVisible();
    expect(await page.evaluate(async (key) => {
      const response = await fetch(`/api/store/layout?publicKey=${key}`);
      return { ok: response.ok, cache: response.headers.get('cache-control') };
    }, owner.publicKey)).toEqual({ ok: true, cache: 'private, no-store' });
    await page.evaluate(async () => { await fetch('/api/auth/logout', { method: 'POST' }); });
    await context.setOffline(true);
    const result = await page.evaluate(async (key) => {
      try { const response = await fetch(`/api/store/layout?publicKey=${key}`); return response.ok; }
      catch { return false; }
    }, owner.publicKey);
    expect(result).toBe(false);
    const cached = await page.evaluate(async () => {
      const requests = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      // Static JS bundles carry code, not drafts; the private document, its data and the layout API must not be cached.
      return requests.flat().filter((p) => !p.startsWith('/_next/static/') && /^\/*api\/(store\/(layout|contact|newsletter)|auth)|\/preview(?:\/|$)/.test(p));
    });
    expect(cached).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});

test('the service worker precaches the app shell without bulk store media', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    // Seed the legacy cache from a same-origin document without App Router scripts.
    await page.goto('/manifest.json');
    await page.evaluate(async () => {
      const legacy = await caches.open('apis');
      await legacy.put('/api/store//layout/', new Response('obsolete private response'));
      await legacy.put('/cached-public-probe', new Response('public response'));
    });
    await page.goto('/');
    await expectWorkerControl(page);
    const cachedPaths = () => page.evaluate(async () => {
      const entries = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys())));
      return entries.flat().map((request) => new URL(request.url).pathname);
    });
    await expect.poll(async () => (await cachedPaths()).filter((path) => path.startsWith('/media/') || path.startsWith('/api/'))).toEqual([]);
    const paths = await cachedPaths();
    expect(paths).toContain('/manifest.json');
    expect(paths).toContain('/cached-public-probe');
    expect(paths.some((path) => path.startsWith('/_next/static/'))).toBe(true);
  } finally { await context.close(); }
});

// Alias spellings of private GET endpoints. The service worker matcher must treat each like its canonical path.
function privateAliases(key: string, storefront: string): string[] {
  const query = `?publicKey=${key}`;
  const paths = ['/api/store/layout', '/api/store/contact', '/api/store/newsletter'];
  return [
    ...paths.flatMap((p) => [`${p}${query}`, `${p}/${query}`, `${p}//${query}`]),
    '/api/auth/session', '/api/auth/session/',
    `${storefront}/preview`, `${storefront}/preview/`,
  ];
}

test('private API aliases (trailing slash, repeated slash) are never cached by the service worker', async ({ owner, browser, baseURL }) => {
  await owner.api.saveDraft({ components: [hero('secret', 'Alias private title')] });
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    await context.addCookies((await owner.api.request.storageState()).cookies);
    const page = await context.newPage();
    await page.goto(`${await storefrontUrl(owner.api)}/preview`);
    await expect(page.getByRole('heading', { name: 'Alias private title' })).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Alias private title' })).toBeVisible();
    const aliases = privateAliases(owner.publicKey, await storefrontUrl(owner.api));
    const fetchAll = (urls: string[]) => page.evaluate(async (list) => Promise.all(list.map(async (url) => {
      try { const r = await fetch(url, { redirect: 'follow' }); return { url, status: r.status, body: (await r.text()).includes('Alias private title') }; }
      catch { return { url, status: 0, body: false }; }
    })), urls);
    // While the owner is signed in the aliases resolve (online, so the worker may try to cache them).
    const online = await fetchAll(aliases);
    expect(online.filter((r) => r.status !== 200).map((r) => r.url)).toEqual([]);
    expect(online.find((r) => r.url === `/api/store/layout/?publicKey=${owner.publicKey}`)?.body).toBe(true);

    await page.evaluate(async () => { await fetch('/api/auth/logout', { method: 'POST' }); });
    // Server-side the canonical request is now refused.
    expect((await page.evaluate(async (key) => (await fetch(`/api/store/layout?publicKey=${key}`)).status, owner.publicKey))).toBe(401);
    // Offline, no alias may be answered from a worker cache.
    await context.setOffline(true);
    const offline = await fetchAll(aliases);
    expect(offline.filter((r) => r.status !== 0).map((r) => `${r.status} ${r.url}`)).toEqual([]);
    expect(offline.some((r) => r.body)).toBe(false);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => !p.startsWith('/_next/static/'));
    });
    // Nothing private under any spelling: no store API, auth or preview entry in any cache.
    expect(cached.filter((p) => /^\/*api\/(store\/(layout|contact|newsletter)|auth)|\/preview(?:\/|$)/.test(p))).toEqual([]);
  } finally { await context.setOffline(false); await context.close(); }
});
