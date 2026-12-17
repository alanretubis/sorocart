import { Keypair } from '@stellar/stellar-sdk';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { adminCookies, adminEmail } from './helpers/admin';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { setAdminCodeAge } from './helpers/db';
import { fakeHorizon } from './helpers/fakeHorizon';
import { noHorizontalOverflow } from './helpers/layout';
import { placeShopperOrderKeepingSession, publishShop, type PlacedOrder } from './helpers/shopper';
import { storeHandle } from './helpers/store';
import { TEST_USDC_ISSUER } from './helpers/test-stellar';
import { installWallet } from './helpers/wallet';

// Payments held until delivery. The app builds, checks and signs real transactions; a stand-in keeps the contracts.
const HAT = { name: 'Hat', priceAmount: 4, priceAssetCode: 'USDC', inventory: 20 };
const card = (page: Page) => page.getByRole('region', { name: /^(Pay with Stellar|Payment)$/ });
const paidFrom = async (request: APIRequestContext, contractId: string) => (await request.post('http://localhost:3106/__paid', { data: { contractId } })).json();
const view = async (placed: PlacedOrder, handle: string) => (await (await placed.page.request.get(`/api/shopper/orders/${placed.number}/payment?store=${handle}`)).json()).payment;

// Turns holding on as the owner does, then opens a shopper's new order with a wallet ready.
async function heldOrder({ owner, browser, baseURL, request, use }: { owner: { page: Page; api: Parameters<typeof publishShop>[0]; publicKey: string }; browser: import('@playwright/test').Browser; baseURL: string; request: APIRequestContext; use: object }) {
  const { page, api, publicKey } = owner;
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const [hat] = await publishShop(api, [HAT]);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Payment settings' }).click();
  const hold = page.getByRole('checkbox', { name: 'Hold USDC payments until delivery' });
  await hold.click();
  await expect(page.getByText('New USDC payments will be held until delivery')).toBeVisible();
  await expect(hold).toBeChecked();
  const handle = await storeHandle(api);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL, use, handle, hat.id, 1);
  const shopper = Keypair.random();
  const wallet = await installWallet(placed.page, shopper);
  await placed.page.goto(`/s/${handle}/order/${placed.number}`);
  const pay = async () => {
    await card(placed.page).getByRole('button', { name: 'Pay with wallet' }).click();
    await expect(card(placed.page).getByText('Payment received. 4.00 USDC is held until your order arrives.')).toBeVisible({ timeout: 20_000 });
    return (await view(placed, handle)).held.contractId as string;
  };
  return { placed, shopper, wallet, handle, pay };
}

test('the shopper pays, accepts delivery, and the store is paid once', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { placed, wallet, shopper, handle, pay } = await heldOrder({ owner, browser, baseURL: baseURL!, request, use: testInfo.project.use });
  const shop = placed.page;
  try {
    // Told before paying, and no address is offered to pay the store directly.
    await expect(card(shop)).toContainText('Your payment is held until your order arrives.');
    await expect(card(shop)).toContainText('minus a 0.3% service fee');
    expect(await view(placed, handle)).toMatchObject({ destination: null, memo: null, uri: null });
    expect(formatViolations(await unexpectedViolations(shop, 'storefront', KNOWN_EXCEPTIONS))).toEqual([]);
    expect(await noHorizontalOverflow(shop)).toBe(true);

    wallet.set({ rejectSign: true });
    await card(shop).getByRole('button', { name: 'Pay with wallet' }).click();
    await expect(card(shop).getByRole('alert')).toContainText('You cancelled in Varial. Nothing was sent.');
    wallet.set({ rejectSign: false });
    const contractId = await pay();
    expect(await paidFrom(request, contractId)).toEqual([]);

    const { page } = owner;
    await page.goto('/orders');
    const article = page.getByRole('article', { name: `Order #${placed.number}` });
    await article.getByRole('button', { name: `View order #${placed.number}` }).click();
    await expect(article).toContainText('4.00 USDC is held. Send the order, then mark it fulfilled.');
    await expect(article.getByText('Refund records')).toHaveCount(0);
    await article.getByRole('button', { name: `Mark fulfilled: order #${placed.number}` }).click();
    await expect(article).toContainText("if they don't answer and no problem is open");

    await shop.reload();
    await expect(card(shop)).toContainText("If you don't answer, the store is paid on");
    // Only the wallet that paid can accept.
    wallet.switchTo(Keypair.random());
    await card(shop).getByRole('button', { name: 'I received my order' }).click();
    await expect(card(shop).getByRole('alert')).toContainText('Use the wallet you paid with');
    expect(await paidFrom(request, contractId)).toEqual([]);
    wallet.switchTo(shopper);
    await card(shop).getByRole('button', { name: 'I received my order' }).click();
    await expect(card(shop)).toContainText('The store has been paid. Thank you!', { timeout: 20_000 });
    await expect(card(shop).getByRole('link', { name: 'View the payment to the store' })).toBeVisible();
    expect(await paidFrom(request, contractId)).toEqual([owner.publicKey]);

    await page.reload();
    await article.getByRole('button', { name: `View order #${placed.number}` }).click();
    await expect(article).toContainText('You were paid 4.00 USDC, minus a 0.3% service fee.');
  } finally { await placed.close(); }
});

test('cancelling the order refunds the shopper', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(120_000);
  const { placed, shopper, pay } = await heldOrder({ owner, browser, baseURL: baseURL!, request, use: testInfo.project.use });
  try {
    const contractId = await pay();
    const { page } = owner;
    await page.goto('/orders');
    const article = page.getByRole('article', { name: `Order #${placed.number}` });
    await article.getByRole('button', { name: `View order #${placed.number}` }).click();
    await article.getByRole('button', { name: `Cancel order #${placed.number}` }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('The held payment goes back to the shopper');
    await confirm.getByRole('button', { name: 'Cancel order' }).click();
    await expect.poll(() => paidFrom(request, contractId), { timeout: 20_000 }).toEqual([shopper.publicKey()]);
    await placed.page.reload();
    await expect(card(placed.page)).toContainText('Your payment was refunded, minus the 0.3% service fee.');
    await expect(card(placed.page).getByRole('link', { name: 'View your refund' })).toBeVisible();
  } finally { await placed.close(); }
});

test('an admin settles a held payment the shopper has a problem with', async ({ owner, browser, baseURL, request }, testInfo) => {
  test.setTimeout(150_000);
  const { placed, shopper, pay } = await heldOrder({ owner, browser, baseURL: baseURL!, request, use: testInfo.project.use });
  const admin = await browser.newContext({ baseURL, viewport: testInfo.project.use.viewport });
  try {
    const contractId = await pay();
    const shop = placed.page;
    await shop.getByRole('button', { name: 'Report a problem' }).click();
    const message = `The hat never came ${contractId.slice(-6)}`;
    await shop.getByRole('combobox', { name: 'What went wrong?' }).click();
    await shop.getByRole('option', { name: "Didn't arrive" }).click();
    await shop.getByLabel('Message').fill(message);
    await shop.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(shop.getByRole('list', { name: 'Conversation' })).toContainText(message);

    await setAdminCodeAge(adminEmail(), 0);
    await admin.addCookies(adminCookies());
    const page = await admin.newPage();
    await page.goto('/admin');
    const item = page.getByRole('region', { name: 'Held payments with a problem' }).getByRole('listitem').filter({ hasText: message }).first();
    await expect(item).toContainText('4 USDC');
    expect(formatViolations(await unexpectedViolations(page, 'builder', []))).toEqual([]);
    expect(await noHorizontalOverflow(page)).toBe(true);
    await item.getByText(`Decide order #${placed.number}`).click();
    await item.getByLabel('Back to the shopper').check();
    await item.getByLabel('Reason for change').fill('The parcel was lost');
    await item.getByRole('button', { name: 'Send the money' }).click();
    await expect.poll(() => paidFrom(request, contractId), { timeout: 20_000 }).toEqual([shopper.publicKey()]);
    await expect(page.getByText(message)).toHaveCount(0);
    await shop.reload();
    await expect(card(shop)).toContainText('Your payment was refunded');
  } finally { await admin.close(); await placed.close(); }
});
