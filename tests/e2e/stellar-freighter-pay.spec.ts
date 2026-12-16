import AxeBuilder from '@axe-core/playwright';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import { expect, test } from './fixtures';
import { fakeHorizon } from './helpers/fakeHorizon';
import { TEST_USDC_ISSUER } from './helpers/test-stellar';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { DEFAULT_CONTACT, newIdentity, newShopperContext, placeShopperOrderKeepingSession, publishShop, signInShopper } from './helpers/shopper';
import { installHana, installWallet, installXBull, type WalletOptions } from './helpers/wallet';
import type { APIRequestContext, Page } from '@playwright/test';
import type { PlacedOrder } from './helpers/shopper';
import { storefrontUrl, storeHandle } from './helpers/store';

// Pay with Freighter: the real app code builds, submits and verifies real transactions against the fake
// Horizon. Only Freighter's message bridge is stubbed; the shopper's key stays in Node.
const XLM_MUG = { name: 'Mug', priceAmount: 2.5, inventory: 20 }; // 2 mugs = 5.00 XLM
const USDC_HAT = { name: 'Hat', priceAmount: 4, priceAssetCode: 'USDC', inventory: 20 }; // 1 hat = 4.00 USDC
const card = (page: Page) => page.getByRole('region', { name: /^(Pay with Stellar|Payment and refunds)$/ });
const payButton = (page: Page) => card(page).getByRole('button', { name: 'Pay with Varial' });
async function payFromChooser(page: Page, name: 'Hana' | 'xBull') {
  await card(page).getByRole('button', { name: 'Pay with wallet' }).click();
  await page.getByRole('dialog', { name: 'Pay with a Stellar wallet' }).getByRole('button', { name: `Pay with ${name}` }).click();
}

type View = { paymentStatus: string; memo: string; txHash: string | null };
async function view(placed: PlacedOrder, publicKey: string): Promise<View> {
  const res = await placed.page.request.get(`/api/shopper/orders/${placed.number}/payment?store=${publicKey}`);
  expect(res.status()).toBe(200);
  return (await res.json()).payment;
}
const paymentsTo = async (request: APIRequestContext, address: string) => {
  const res = await request.get(`http://localhost:3102/accounts/${address}/payments?order=desc&limit=200&join=transactions`);
  return (await res.json())._embedded.records as Array<{ transaction_hash: string; amount: string }>;
};

// Opens the order with a stubbed Freighter for a funded shopper wallet.
async function openWithWallet(placed: PlacedOrder, handle: string, request: APIRequestContext, opts: WalletOptions & { account?: { exists: boolean; usdcIssuer?: string; balance?: string } } = {}) {
  const shopper = Keypair.random();
  await fakeHorizon.setAccount(request, shopper.publicKey(), opts.account ?? { exists: true });
  const wallet = await installWallet(placed.page, shopper, opts);
  await placed.page.goto(`/s/${handle}/order/${placed.number}`);
  await expect(payButton(placed.page)).toBeVisible();
  return { shopper, wallet };
}

test('XLM: one press pays the order, it shows Paid at once, and the owner sees it Paid', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await openWithWallet(placed, await storeHandle(owner.api), request);
    await payButton(placed.page).click();
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
    const [recorded] = await paymentsTo(request, publicKey);
    expect(recorded.amount).toBe('5.0000000');
    await expect(card(placed.page).getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${recorded.transaction_hash}`);
    expect((await view(placed, publicKey)).txHash).toBe(recorded.transaction_hash);
    await page.goto('/orders');
    const article = page.getByRole('article', { name: `Order #${placed.number}` });
    await expect(article.getByText('Paid', { exact: true })).toBeVisible();
  } finally { await placed.close(); }
});

test('USDC: pays in the configured USDC when both sides trust the issuer', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const [hat] = await publishShop(api, [USDC_HAT]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), hat.id, 1);
  try {
    await openWithWallet(placed, await storeHandle(owner.api), request, { account: { exists: true, usdcIssuer: TEST_USDC_ISSUER } });
    await payButton(placed.page).click();
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
    expect((await view(placed, publicKey)).paymentStatus).toBe('PAID');
  } finally { await placed.close(); }
});

test('Hana pays on Testnet and rejects an envelope signed for another network', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const shopper = Keypair.random();
    await fakeHorizon.setAccount(request, shopper.publicKey(), { exists: true });
    const wallet = await installHana(placed.page, shopper);
    wallet.signOn(Networks.PUBLIC);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await payFromChooser(placed.page, 'Hana');
    await expect(card(placed.page).getByRole('alert')).toContainText('Nothing was sent');
    expect(await paymentsTo(request, publicKey)).toEqual([]);
    wallet.signOn(Networks.TESTNET);
    await payFromChooser(placed.page, 'Hana');
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
    const [recorded] = await paymentsTo(request, publicKey);
    expect(recorded.amount).toBe('5.0000000');
    expect((await view(placed, publicKey)).txHash).toBe(recorded.transaction_hash);
  } finally { await placed.close(); }
});

test('xBull can retry after cancellation, another signer, or a signature for another network', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const shopper = Keypair.random();
    await fakeHorizon.setAccount(request, shopper.publicKey(), { exists: true });
    const wallet = await installXBull(placed.page, shopper);
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    const alert = card(placed.page).getByRole('alert');
    wallet.rejectSign(true);
    await payFromChooser(placed.page, 'xBull');
    await expect(alert).toContainText('You cancelled the payment in xBull');
    wallet.rejectSign(false);
    wallet.signWith(Keypair.random());
    await payFromChooser(placed.page, 'xBull');
    await expect(alert).toContainText('Nothing was sent');
    wallet.signWith(shopper);
    wallet.signOn(Networks.PUBLIC);
    await payFromChooser(placed.page, 'xBull');
    await expect(alert).toContainText('Nothing was sent');
    expect(await paymentsTo(request, publicKey)).toEqual([]);
    wallet.signOn(Networks.TESTNET);
    await payFromChooser(placed.page, 'xBull');
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
    expect((await view(placed, publicKey)).paymentStatus).toBe('PAID');
  } finally { await placed.close(); }
});

test('a rejected signature sends nothing and says so; pressing again after approving pays', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { wallet } = await openWithWallet(placed, await storeHandle(owner.api), request, { rejectSign: true });
    await payButton(placed.page).click();
    await expect(card(placed.page).getByRole('alert')).toHaveText('You cancelled the payment in Varial. Nothing was sent.');
    await expect(card(placed.page).getByRole('status')).toHaveText('Watching for your payment…');
    expect(await paymentsTo(request, publicKey)).toEqual([]);
    wallet.set({ rejectSign: false });
    await payButton(placed.page).click();
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
  } finally { await placed.close(); }
});

test('an unfunded wallet, no USDC trustline, too little balance, the wrong network and a switched account each explain themselves and pay nothing', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(150_000);
  const { api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const [mug, hat] = await publishShop(api, [XLM_MUG, USDC_HAT]);
  const cases: Array<[string, string, WalletOptions & { account?: { exists: boolean; usdcIssuer?: string; balance?: string } }, string]> = [
    ['unfunded', mug.id, { account: { exists: false } }, "Your Varial account isn't funded on Testnet yet."],
    ['no trustline', hat.id, {}, "Your Varial account can't hold USDC yet. Add a USDC trustline, then try again."],
    ['too little', mug.id, { account: { exists: true, balance: '1.0000000' } }, "Your Varial account doesn't have enough XLM for this payment and the network fee."],
    ['wrong network', mug.id, { networkPassphrase: 'Public Global Stellar Network ; September 2015' }, 'Varial is on another network. Switch it to Testnet, then try again.'],
    ['switched account', mug.id, { signWith: Keypair.random() }, 'Varial signed with a different account. Nothing was sent. Try again.'],
  ];
  for (const [label, productId, opts, message] of cases) {
    const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), productId, productId === mug.id ? 2 : 1);
    try {
      await openWithWallet(placed, await storeHandle(owner.api), request, opts);
      await payButton(placed.page).click();
      await expect(card(placed.page).getByRole('alert'), label).toHaveText(message);
      await expect(payButton(placed.page), label).toBeEnabled();
      expect((await view(placed, publicKey)).paymentStatus, label).toBe('UNPAID');
    } finally { await placed.close(); }
  }
  expect(await paymentsTo(request, publicKey)).toEqual([]);
});

test('a submission that times out warns against paying again, and the order still turns Paid when the payment lands', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { shopper } = await openWithWallet(placed, await storeHandle(owner.api), request);
    await fakeHorizon.submitTimeout(request, shopper.publicKey(), true);
    await payButton(placed.page).click();
    await expect(card(placed.page).getByRole('alert')).toContainText("Don't pay again yet");
    await expect(payButton(placed.page)).toHaveCount(0);
    await expect(card(placed.page).getByRole('status')).toHaveText('Payment sent. Waiting for the network to confirm it…');
    const { memo } = await view(placed, publicKey);
    await fakeHorizon.addPayment(request, { to: publicKey, amount: '5.0000000', memo });
    await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 30_000 });
  } finally { await placed.close(); }
});

test("a reported hash only settles its own order: another order's hash, a made-up hash, another shopper and a foreign origin change nothing", async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const a = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const bobCtx = await newShopperContext(browser, baseURL!, testInfo.project.use);
  try {
    // Order A is paid through Freighter; order B (placed by the same shopper) is not.
    await openWithWallet(a, await storeHandle(owner.api), request);
    await payButton(a.page).click();
    await expect(card(a.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 15_000 });
    const hashA = (await view(a, publicKey)).txHash as string;
    const origin = { Origin: new URL(baseURL!).origin };
    const add = await a.page.request.post('/api/shopper/cart/items', { headers: origin, data: { store: publicKey, productId: mug.id, quantity: 2 } });
    expect(add.status()).toBe(200);
    const placedB = await a.page.request.post('/api/shopper/checkout', { headers: origin, data: { store: publicKey, ...DEFAULT_CONTACT } });
    expect(placedB.status()).toBe(201);
    const bNumber = (await placedB.json()).number as number;
    const report = (page: Page, n: number, txHash: string, headers: Record<string, string> = origin) => page.request.post(`/api/shopper/orders/${n}/payment`, { data: { store: publicKey, txHash }, headers });
    const statusOf = async (n: number) => (await (await a.page.request.get(`/api/shopper/orders/${n}/payment?store=${publicKey}`)).json()).payment.paymentStatus;

    expect((await report(a.page, bNumber, hashA)).status()).toBe(200);
    expect(await statusOf(bNumber)).toBe('UNPAID');
    expect((await report(a.page, bNumber, 'f'.repeat(64))).status()).toBe(200);
    expect(await statusOf(bNumber)).toBe('UNPAID');
    expect((await report(a.page, bNumber, 'not-a-hash')).status()).toBe(400);

    const bob = await bobCtx.newPage();
    await bob.goto(await storefrontUrl(api));
    await signInShopper(bob, newIdentity('Bob'));
    expect((await report(bob, bNumber, hashA)).status()).toBe(404);
    expect((await report(a.page, bNumber, hashA, { Origin: 'https://evil.example' })).status()).toBe(403);
    expect(await statusOf(bNumber)).toBe('UNPAID');
  } finally { await bobCtx.close(); await a.close(); }
});

test('the panel with the button and with an error has no axe violations in light and dark and does not overflow', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await openWithWallet(placed, await storeHandle(owner.api), request, { rejectSign: true });
    await expect(placed.page.getByAltText(/QR code/)).toBeVisible();
    const scan = async (label: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(placed.page, scheme);
        const results = await new AxeBuilder({ page: placed.page }).include('section').withTags(WCAG_TAGS).analyze();
        expect(formatViolations(results.violations), `${label} (${scheme})`).toEqual([]);
        expect(await noHorizontalOverflow(placed.page), `${label} overflow`).toBe(true);
      }
    };
    await scan('panel with the button');
    await payButton(placed.page).click();
    await expect(card(placed.page).getByRole('alert')).toBeVisible();
    await placed.page.mouse.move(0, 0); // scan the resting button, not its hover colour
    await scan('panel with an error');
  } finally { await placed.close(); }
});

test('paid from another wallet while Varial is open: the page turns Paid, and approving anyway warns of a double payment', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    const { memo } = await view(placed, publicKey);
    // Freighter's popup stays open until the order has been paid by "QR" and the page shows it.
    await openWithWallet(placed, await storeHandle(owner.api), request, {
      beforeSign: async () => {
        await fakeHorizon.addPayment(request, { to: publicKey, amount: '5', memo, hash: 'f'.repeat(64) });
        await expect(card(placed.page).getByText('Payment received. Thank you!')).toBeVisible({ timeout: 30_000 });
        await expect(payButton(placed.page)).toBeHidden();
      },
    });
    await payButton(placed.page).click();
    const warning = card(placed.page).getByRole('alert');
    await expect(warning).toHaveText(/It looks like you paid twice\. Contact the store about a refund\./, { timeout: 30_000 });
    const second = (await paymentsTo(request, publicKey)).find((p) => p.transaction_hash !== 'f'.repeat(64))!;
    await expect(warning.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${second.transaction_hash}`);
    expect((await view(placed, publicKey)).txHash).toBe('f'.repeat(64));
    await placed.page.reload();
    await expect(card(placed.page).getByRole('alert')).toContainText('It looks like you paid twice.');
    await owner.page.goto('/orders');
    const article = owner.page.getByRole('article', { name: `Order #${placed.number}` });
    await expect(article.getByText('Paid more than once — refund due')).toBeVisible();
    await expect(article.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${second.transaction_hash}`);
  } finally { await placed.close(); }
});

test('no Varial installed: pressing Pay shows how to install it, and the QR code stays', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [XLM_MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  try {
    await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
    await payButton(placed.page).click();
    const prompt = card(placed.page).getByRole('alert');
    await expect(prompt).toContainText("Varial isn't installed.", { timeout: 20_000 });
    await expect(prompt.getByRole('link', { name: /Install Varial/ })).toHaveAttribute('href', 'https://www.varialwallet.com/');
    await expect(prompt.getByRole('button', { name: "I've installed it" })).toBeVisible();
    await expect(card(placed.page).getByAltText(`QR code to pay order #${placed.number}`)).toBeVisible();
    expect((await view(placed, publicKey)).paymentStatus).toBe('UNPAID');
    await placed.page.mouse.move(0, 0);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(placed.page, scheme);
      const results = await new AxeBuilder({ page: placed.page }).include('section').withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), `axe with the install prompt (${scheme})`).toEqual([]);
    }
    expect(await noHorizontalOverflow(placed.page)).toBe(true);
  } finally { await placed.close(); }
});
