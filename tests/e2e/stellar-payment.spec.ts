import { randomBytes } from 'node:crypto';
import { openOrderDetails } from './helpers/owner-orders';
import AxeBuilder from '@axe-core/playwright';
import { Keypair } from '@stellar/stellar-sdk';
import { expect, requireBaseUrl, seedWallet, test, withOwner } from './fixtures';
import { clearPaymentMemos } from './helpers/db';
import { fakeHorizon } from './helpers/fakeHorizon';
import { OTHER_ISSUER, TEST_USDC_ISSUER } from './helpers/test-stellar';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import { newIdentity, newShopperContext, placeShopperOrderKeepingSession, publishShop, signInShopper } from './helpers/shopper';
import type { Page } from '@playwright/test';
import type { PlacedOrder } from './helpers/shopper';
import { storefrontUrl, storeHandle } from './helpers/store';

const XLM_MUG = { name: 'Mug', priceAmount: 2.5, inventory: 20 }; // 2 mugs = 5.00 XLM
const USDC_HAT = { name: 'Hat', priceAmount: 4, priceAssetCode: 'USDC', inventory: 20 }; // 1 hat = 4.00 USDC
const EURC_PEN = { name: 'Pen', priceAmount: 1, priceAssetCode: 'EURC', inventory: 20 };
const card = (page: Page) => page.getByRole('region', { name: 'Pay with Stellar' });

async function payment(placed: PlacedOrder, publicKey: string) {
  const res = await placed.page.request.get(`/api/shopper/orders/${placed.number}/payment?store=${publicKey}`);
  expect(res.status()).toBe(200);
  return (await res.json()).payment as { payable: boolean; paymentStatus: string; memo: string; destination: string; uri: string; txHash: string | null; amount: string };
}
const status = async (placed: PlacedOrder, publicKey: string) => (await payment(placed, publicKey)).paymentStatus;

test('the owner sets a receiving address, sees warnings, and can go back to the default', async ({ owner, request }) => {
  const { page, publicKey } = owner;
  const custom = Keypair.random().publicKey();
  await fakeHorizon.setAccount(request, custom, { exists: false });
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Payment settings' }).click();
  const input = page.getByLabel('Receiving address');
  await expect(input).toHaveValue(publicKey);
  await expect(page.getByText('This is the wallet you sign in with.')).toBeVisible();
  await input.fill(custom);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Payment address saved')).toBeVisible();
  await expect(page.getByText('This account does not exist on the network yet. Fund it before taking payments.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Payment settings' }).click();
  await expect(page.getByLabel('Receiving address')).toHaveValue(custom);
  await fakeHorizon.setAccount(request, custom, { exists: true });
  await page.reload();
  await page.getByRole('button', { name: 'Payment settings' }).click();
  await expect(page.getByText('This account has no USDC trustline, so it cannot receive USDC.')).toBeVisible();
  await page.getByRole('button', { name: 'Use my sign-in wallet' }).click();
  await expect(page.getByText('Payment address reset')).toBeVisible();
  await expect(page.getByLabel('Receiving address')).toHaveValue(publicKey);
});

test('an invalid or secret-key-shaped address is refused and never echoed by the server', async ({ owner }) => {
  const { page, api } = owner;
  const secret = Keypair.random().secret();
  const res = await api.request.patch('/api/store/payment-settings', { data: { address: secret } });
  expect(res.status()).toBe(400);
  expect(await res.text()).not.toContain(secret);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Payment settings' }).click();
  await page.getByLabel('Receiving address').fill('not-an-address');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter a valid Stellar address' })).toBeVisible();
  const settings = await (await api.request.get('/api/store/payment-settings')).json();
  expect(settings.isDefault).toBe(true);
});

test('an XLM order shows the payment panel with the amount, address, memo, QR code and a SEP-7 link', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(card(placed.page)).toBeVisible();
    await expect(card(placed.page).getByText('5.00 XLM')).toBeVisible();
    await expect(card(placed.page).getByText(publicKey)).toBeVisible();
    const p = await payment(placed, publicKey);
    expect(p.memo).toMatch(/^SC-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
    await expect(card(placed.page).getByText(p.memo)).toBeVisible();
    await expect(placed.page.getByAltText(`QR code to pay order #${placed.number}`)).toBeVisible();
    await expect(card(placed.page).getByRole('status')).toHaveText('Watching for your payment…');
    const uri = new URL(p.uri.replace('web+stellar:', 'https://x/'));
    expect(Object.fromEntries(uri.searchParams)).toMatchObject({ destination: publicKey, amount: '5.00', memo: p.memo, memo_type: 'MEMO_TEXT' });
    expect(uri.searchParams.get('asset_code')).toBeNull();
  } finally { await placed.close(); }
});

test('a USDC order includes the configured issuer in the link', async ({ owner, browser, baseURL, request }, testInfo) => {
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const [hat] = await publishShop(api, [USDC_HAT]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), hat.id, 1);
  try {
    const p = await payment(placed, publicKey);
    const uri = new URL(p.uri.replace('web+stellar:', 'https://x/'));
    expect(uri.searchParams.get('asset_code')).toBe('USDC');
    expect(uri.searchParams.get('asset_issuer')).toBe(TEST_USDC_ISSUER);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(card(placed.page).getByText('4.00 USDC')).toBeVisible();
    await expect(card(placed.page).getByText(`Issuer ${TEST_USDC_ISSUER}`)).toBeVisible();
  } finally { await placed.close(); }
});

test('the Stellar QR is offered after the store receiving wallet is activated', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: false });
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(placed.page.getByText(/receiving wallet needs to be activated/)).toBeVisible();
    const qr = placed.page.getByAltText(`QR code to pay order #${placed.number}`);
    await expect(qr).toHaveCount(0);
    await expect(placed.page.getByRole('button', { name: 'Pay with Varial' })).toHaveCount(0);

    await fakeHorizon.setAccount(request, publicKey, { exists: true });
    await placed.page.getByRole('button', { name: 'Check receiving wallet' }).click();
    await expect(qr).toBeVisible();
    await expect(placed.page.getByRole('button', { name: 'Pay with Varial' })).toBeEnabled();
    await expect(placed.page.getByRole('button', { name: 'Copy Stellar payment link' })).toBeVisible();
  } finally { await placed.close(); }
});

test('a USDC order can be paid after the store adds the configured issuer trustline', async ({ owner, browser, baseURL, request }, testInfo) => {
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: OTHER_ISSUER });
  const [hat] = await publishShop(api, [USDC_HAT]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), hat.id, 1);
  try {
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    const panel = card(placed.page);
    const blockedPanel = placed.page.getByRole('region', { name: 'Payment', exact: true });
    const qr = panel.getByAltText(`QR code to pay order #${placed.number}`);
    const copyLink = panel.getByRole('button', { name: 'Copy Stellar payment link' });
    await expect(blockedPanel.getByRole('status')).toContainText('needs a trustline for this Testnet USDC');
    await expect(placed.page.getByAltText(`QR code to pay order #${placed.number}`)).toHaveCount(0);
    await expect(placed.page.getByRole('button', { name: 'Copy Stellar payment link' })).toHaveCount(0);
    await expect(placed.page.getByRole('button', { name: 'Pay with Varial' })).toHaveCount(0);

    await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
    await blockedPanel.getByRole('button', { name: 'Check receiving wallet' }).click();
    await expect(qr).toBeVisible();
    await expect(copyLink).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Pay with Varial' })).toBeEnabled();

    const { uri, memo } = await payment(placed, publicKey);
    const query = new URL(uri.replace('web+stellar:', 'https://example.test/')).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({
      destination: publicKey, amount: '4.00', memo, asset_code: 'USDC', asset_issuer: TEST_USDC_ISSUER,
    });
  } finally { await placed.close(); }
});

test('a matching XLM payment marks the order Paid for the shopper (no reload) and for the owner', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { memo } = await payment(placed, publicKey);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(card(placed.page).getByRole('status')).toBeVisible();
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5.0000000', memo, hash: 'a'.repeat(64) });
    await expect(placed.page.getByRole('region', { name: 'Payment and refunds' }).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 30_000 });
    await expect(placed.page.getByRole('region', { name: 'Payment and refunds' }).getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${'a'.repeat(64)}`);
    await page.goto('/orders');
    await openOrderDetails(page, placed.number);
    const article = page.getByRole('article', { name: `Order #${placed.number}` });
    await expect(article.getByText('Paid', { exact: true })).toBeVisible();
    await expect(article).toContainText('a'.repeat(64));
  } finally { await placed.close(); }
});

test('a matching USDC payment marks the order Paid, and a wrong issuer or a look-alike asset does not', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const [hat] = await publishShop(api, [USDC_HAT]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), hat.id, 1);
  try {
    const { memo } = await payment(placed, publicKey);
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '4', memo, asset: { code: 'USDC', issuer: OTHER_ISSUER } });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '4', memo, asset: 'native' });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '4', memo, asset: { code: 'EURC', issuer: TEST_USDC_ISSUER } });
    expect(await status(placed, publicKey)).toBe('UNPAID');
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '4.0000000', memo, asset: { code: 'USDC', issuer: TEST_USDC_ISSUER } });
    await expect.poll(() => status(placed, publicKey), { timeout: 30_000, intervals: [1000] }).toBe('PAID');
  } finally { await placed.close(); }
});

test('underpaying, a wrong memo, a credit asset named XLM, a failed transaction and another address do not settle; paying in full does', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { memo } = await payment(placed, publicKey);
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '4.9999999', memo });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo: 'SC-WRONGMEMO2' });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo: memo.toLowerCase() });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo, memoType: 'id' });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo, asset: { code: 'XLM', issuer: OTHER_ISSUER } });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo, successful: false });
    await fakeHorizon.addPayment(request, { to: Keypair.random().publicKey(), amount: '5', memo });
    expect(await status(placed, publicKey)).toBe('UNPAID');
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5.0000000', memo, type: 'path_payment_strict_receive' });
    await expect.poll(() => status(placed, publicKey), { timeout: 30_000, intervals: [1000] }).toBe('PAID');
  } finally { await placed.close(); }
});

test('overpaying settles, and one transaction cannot settle two orders', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const first = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const second = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const m1 = (await payment(first, publicKey)).memo;
    const m2 = (await payment(second, publicKey)).memo;
    expect(m1).not.toBe(m2);
    const hash = randomBytes(32).toString('hex');
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '500', memo: m1, hash });
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '500', memo: m2, hash });
    // Both orders name the same transaction, so at most one can be settled by it (which one is arbitrary).
    await expect.poll(async () => (await status(first, publicKey)) === 'PAID' || (await status(second, publicKey)) === 'PAID', { timeout: 30_000, intervals: [1000] }).toBe(true);
    const statuses = [await status(first, publicKey), await status(second, publicKey)].sort();
    expect(statuses).toEqual(['PAID', 'UNPAID']);
  } finally { await first.close(); await second.close(); }
});

test('a cancelled order that is then paid shows the owner a refund warning', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { memo } = await payment(placed, publicKey);
    expect((await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'cancel' } })).ok()).toBe(true);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(placed.page.getByText('This order was cancelled. Please do not send a payment.')).toBeVisible();
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo });
    await expect.poll(async () => (await (await api.request.get('/api/store/orders')).json()).orders[0].paymentStatus, { timeout: 30_000, intervals: [1000] }).toBe('PAID');
    await page.goto('/orders');
    await expect(page.getByText('Cancelled but paid. Refund the shopper.')).toBeVisible();
    await placed.page.reload();
    const settled = placed.page.getByRole('region', { name: 'Payment and refunds' });
    await expect(settled.getByText('This order was cancelled. Your payment was received, so contact the store about a refund.')).toBeVisible();
    await expect(settled.getByRole('link', { name: 'View transaction' })).toBeVisible();
  } finally { await placed.close(); }
});

test('Horizon failing leaves the order unpaid and every page still loads', async ({ owner, browser, baseURL, request }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await fakeHorizon.fail(request, publicKey, true);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await expect(card(placed.page).getByRole('status')).toHaveText('Watching for your payment…');
    expect(await status(placed, publicKey)).toBe('UNPAID');
    await page.goto('/orders');
    await expect(page.getByRole('article', { name: `Order #${placed.number}` }).getByText('Unpaid')).toBeVisible();
    await page.getByRole('button', { name: 'Payment settings' }).click();
    await expect(page.getByLabel('Receiving address')).toBeVisible();
  } finally { await fakeHorizon.fail(request, publicKey, false); await placed.close(); }
});

test('another shopper, another store and a signed-out caller cannot read payment details', async ({ owner, browser, baseURL, playwright, request }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const bobCtx = await newShopperContext(browser, baseURL!, testInfo.project.use);
  try {
    const bob = await bobCtx.newPage();
    await bob.goto(await storefrontUrl(api));
    await signInShopper(bob, newIdentity('Bob'));
    expect((await bob.request.get(`/api/shopper/orders/${placed.number}/payment?store=${publicKey}`)).status()).toBe(404);
    expect((await request.get(`/api/shopper/orders/${placed.number}/payment?store=${publicKey}`)).status()).toBe(404);
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
      await publishShop(other.api, [XLM_MUG]);
      expect((await placed.page.request.get(`/api/shopper/orders/${placed.number}/payment?store=${other.publicKey}`)).status()).toBe(404);
    });
  } finally { await bobCtx.close(); await placed.close(); }
});

test('an order priced in another asset, and an order with no memo, say the store will arrange payment', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [pen, mug] = await publishShop(api, [EURC_PEN, XLM_MUG]);
  const eurc = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), pen.id, 1);
  const old = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    await clearPaymentMemos(publicKey); // as for an order placed before Stellar payments existed
    for (const placed of [eurc, old]) {
      await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
      await expect(placed.page.getByText('The store will contact you to arrange payment.')).toBeVisible();
      await expect(placed.page.getByAltText(/QR code/)).toHaveCount(0);
      expect((await payment(placed, publicKey)).payable).toBe(false);
    }
    await page.goto('/orders');
    await expect(page.getByText('Payment arranged with the store.')).toHaveCount(2);
  } finally { await eurc.close(); await old.close(); }
});

test('the shopper panel and the owner settings and badges have no axe violations in light and dark and do not overflow', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const unpaid = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const paid = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo: (await payment(paid, publicKey)).memo });
    await expect.poll(() => status(paid, publicKey), { timeout: 30_000, intervals: [1000] }).toBe('PAID');
    const scan = async (target: Page, selector: string, label: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await target.emulateMedia({ colorScheme: scheme });
        const results = await new AxeBuilder({ page: target }).include(selector).withTags(WCAG_TAGS).analyze();
        expect(formatViolations(results.violations), `${label} (${scheme})`).toEqual([]);
        expect(await noHorizontalOverflow(target), `${label} overflow`).toBe(true);
      }
    };
    await unpaid.page.goto(`${await storefrontUrl(api)}/order/${unpaid.number}`);
    await expect(unpaid.page.getByAltText(/QR code/)).toBeVisible();
    await scan(unpaid.page, 'section', 'unpaid panel');
    await paid.page.goto(`${await storefrontUrl(api)}/order/${paid.number}`);
    await expect(paid.page.getByText('Payment received. Thank you!')).toBeVisible();
    await scan(paid.page, 'section', 'paid panel');
    await page.goto('/orders');
    await expect(page.getByRole('article')).toHaveCount(2);
    await scan(page, 'main', 'owner orders and settings');
  } finally { await unpaid.close(); await paid.close(); }
});

test('the payment settings and payment APIs are never served from a service-worker cache', async ({ owner, browser, baseURL, request }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const memo = (await payment(placed, publicKey)).memo;
    await context.addCookies((await api.request.storageState()).cookies);
    await seedWallet(context, publicKey);
    const page = await context.newPage();
    await page.goto('/orders');
    await page.getByRole('button', { name: 'Payment settings' }).click();
    await expect(page.getByLabel('Receiving address')).toHaveValue(publicKey);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await page.getByRole('button', { name: 'Payment settings' }).click();
    await expect(page.getByLabel('Receiving address')).toHaveValue(publicKey);
    const urls = ['/api/store/payment-settings', '/api/store/payment-settings/', '/api/store/payment-settings//'];
    const online = await page.evaluate(async (list) => Promise.all(list.map(async (u) => { const r = await fetch(u); return [r.status, r.headers.get('cache-control')]; })), urls);
    expect(online.map(([s]) => s)).toEqual([200, 200, 200]);
    expect(online.map(([, c]) => c)).toEqual(Array(3).fill('private, no-store'));
    await context.setOffline(true);
    const offline = await page.evaluate(async (list) => Promise.all(list.map(async (u) => {
      try { const r = await fetch(u); return { status: r.status, body: (await r.text()).includes('address') }; } catch { return { status: 0, body: false }; }
    })), urls);
    expect(offline.filter((r) => r.status !== 0 || r.body)).toEqual([]);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
      return keys.flat().filter((p) => /^\/*api\/(store\/payment-settings|shopper)/.test(p));
    });
    expect(cached).toEqual([]);
    expect(memo).toMatch(/^SC-/);
    void request;
  } finally { await context.setOffline(false); await context.close(); await placed.close(); }
});
