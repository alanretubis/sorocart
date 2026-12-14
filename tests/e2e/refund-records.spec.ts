import { openOrderDetails } from './helpers/owner-orders';
import { Keypair } from '@stellar/stellar-sdk';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, withOwner } from './fixtures';
import { ordered } from './helpers/blocks';
import { placeShopperOrderKeepingSession, productGrid } from './helpers/shopper';
import { fakeHorizon } from './helpers/fakeHorizon';
import { noHorizontalOverflow, waitForTransitions } from './helpers/layout';
import { TEST_USDC_ISSUER } from './helpers/test-stellar';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { reviewShot } from './helpers/review-shots';
import { installWallet } from './helpers/wallet';
import type { Locator, Page } from '@playwright/test';
import { storefrontUrl, storeHandle } from './helpers/store';

async function verifyRefundRecord(card: Locator, count: number) {
  const records = card.getByRole('list', { name: 'Verified refund transactions' }).getByRole('listitem');
  await expect(async () => {
    // A request can finish between attempts, after removing the verification button.
    if (await records.count() !== count) {
      await card.getByRole('button', { name: 'Verify and record refund' }).click({ timeout: 12_000 });
    }
    await expect(records).toHaveCount(count, { timeout: 12_000 });
  }).toPass({ intervals: [5500], timeout: 45_000 });
}

/** Scans one part of a page in light and dark. */
async function scan(page: Page, selector: string, label: string) {
  // At rest, as in a11y.spec.ts: the shared primary button's hover colour is an app-wide finding.
  await page.mouse.move(0, 0);
  for (const dark of [false, true]) {
    await page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark);
    await waitForTransitions(page);
    const results = await new AxeBuilder({ page }).include(selector).withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `${label} axe (${dark ? 'dark' : 'light'})`).toEqual([]);
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
}

test('an owner records partial then full refunds; shopper history and cancellation warnings reflect the verified balance', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey } = owner;
  const buyer = Keypair.random().publicKey();
  const originalHash = Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
  const product = await api.addProduct({ name: 'Refund test item', priceAmount: 20, inventory: 10 });
  await api.saveDraft({ components: ordered([productGrid()]) }); await api.publish();
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), product.id, 1);
  try {
    const endpoint = `/api/shopper/orders/${placed.number}/payment?store=${publicKey}`;
    const before = await placed.page.request.get(endpoint); const { payment } = await before.json();
    await fakeHorizon.addPayment(api.request, { from: buyer, to: publicKey, hash: originalHash, memo: payment.memo, amount: '20.0000000' });
    await expect.poll(async () => (await (await placed.page.request.get(endpoint)).json()).payment.paymentStatus, { intervals: [5500], timeout: 20_000 }).toBe('PAID');
    await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'cancel' } });
    await page.goto('/orders');
    await openOrderDetails(page, placed.number);
    const card = page.getByRole('article', { name: `Order #${placed.number}` });
    await card.getByRole('button', { name: 'Record a refund' }).click();
    for (let index = 0; index < 2; index++) {
      // Stop shopper settlement polling from competing with verification on the same store throttle.
      await placed.page.goto('about:blank');
      const amount = ['5', '15'][index];
      await expect(async () => {
        await card.getByRole('button', { name: 'Prepare refund details' }).click();
        await expect(card.getByLabel('Refund amount (XLM)')).toBeVisible();
      }).toPass({ intervals: [5500], timeout: 20_000 });
      await expect(card.getByText(buyer, { exact: true })).toHaveCount(0);
      if (index === 0) {
        await card.getByLabel('Refund amount (XLM)').fill('20.0000001');
        await card.getByRole('button', { name: 'Continue to wallet checklist' }).click();
        await expect(card.getByLabel('Refund amount (XLM)')).toBeFocused();
        await expect(card.getByRole('alert')).toHaveText('Enter at most 20.00 XLM, the amount not yet refunded.');
        await scan(page, `#refunds-${placed.number}`, 'amount step');
        await reviewShot(page, 'refund owner 1 amount refused');
      }
      await card.getByLabel('Refund amount (XLM)').fill(amount);
      await card.getByRole('button', { name: 'Continue to wallet checklist' }).click();
      await expect(card.getByRole('heading', { name: 'Wallet checklist' })).toBeFocused();
      await expect(card.getByText(buyer, { exact: true })).toBeVisible();
      if (index === 0) {
        await scan(page, `#refunds-${placed.number}`, 'wallet checklist');
        await reviewShot(page, 'refund owner 2 wallet checklist');
      }
      const hash = Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
      await fakeHorizon.addPayment(api.request, { from: publicKey, to: buyer, hash, memo: payment.memo, amount });
      await card.getByLabel('Refund transaction hash (after sending)').fill(hash);
      await verifyRefundRecord(card, index + 1);
      await placed.page.goto(`${await storefrontUrl(api)}/order/${placed.number}`);
      await expect(placed.page.getByRole('list', { name: 'Verified refund transactions' }).getByRole('listitem')).toHaveCount(index + 1);
      await expect(card.getByRole('heading', { name: 'Refund records' })).toBeFocused();
      if (index === 0) await expect(card.getByText('Cancelled but paid. Refund remaining: 15.00 XLM.')).toBeVisible();
      await reviewShot(page, `refund owner 3 recorded ${index === 0 ? 'partial' : 'full'}`);
      await scan(placed.page, 'section[aria-labelledby="pay-heading"]', 'shopper refund records');
      await reviewShot(placed.page, `refund shopper order ${index === 0 ? 'partial' : 'full'}`);
    }
    await expect(card.getByText('Cancelled but paid. Refund the shopper.')).toHaveCount(0);
    await expect(card.getByText(/Refund remaining:/)).toHaveCount(0);
    await expect(card.getByText('Fully refunded. There is nothing left to return.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Prepare refund details' })).toHaveCount(0);
    await expect(placed.page.getByRole('heading', { level: 1, name: `Order #${placed.number}`, exact: true })).toBeVisible();
    await expect(placed.page.getByRole('region', { name: 'Payment and refunds' })).toBeVisible();
    await placed.page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(placed.page.getByText('Purchase payment refunded', { exact: true })).toBeVisible();
    await expect(placed.page.getByText('Cancelled — refund due', { exact: true })).toHaveCount(0);
    await reviewShot(placed.page, 'refund shopper my orders');
    expect(await noHorizontalOverflow(page)).toBe(true); expect(await noHorizontalOverflow(placed.page)).toBe(true);
  } finally { await placed.context.close(); }
});

test('USDC duplicate refunds remain separate from the purchase and can be recorded after an issue closes', async ({ owner, browser, baseURL, playwright }, testInfo) => {
  test.setTimeout(150_000);
  const { page, api, publicKey } = owner;
  const buyer = Keypair.random().publicKey();
  const hash = () => Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
  const primary = hash(); const extra = hash(); const returned = hash();
  const asset = { code: 'USDC', issuer: TEST_USDC_ISSUER };
  await fakeHorizon.setAccount(api.request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const product = await api.addProduct({ name: 'USDC refund item', priceAmount: 20, priceAssetCode: 'USDC', inventory: 10 });
  await api.saveDraft({ components: ordered([productGrid()]) }); await api.publish();
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), product.id, 1);
  try {
    const endpoint = `/api/shopper/orders/${placed.number}/payment?store=${publicKey}`;
    const { payment } = await (await placed.page.request.get(endpoint)).json();
    await fakeHorizon.addPayment(api.request, { from: buyer, to: publicKey, hash: primary, memo: payment.memo, amount: '20', asset });
    await expect.poll(async () => (await (await placed.page.request.get(endpoint)).json()).payment.paymentStatus, { intervals: [5500], timeout: 20_000 }).toBe('PAID');
    await fakeHorizon.addPayment(api.request, { from: buyer, to: publicKey, hash: extra, memo: payment.memo, amount: '20', asset });
    const origin = { Origin: new URL(baseURL!).origin };
    const reported = await placed.page.request.post(`/api/shopper/orders/${placed.number}/payment`, { headers: origin, data: { store: publicKey, txHash: extra } });
    expect(reported.status()).toBe(200);
    expect((await reported.json()).payment.extraTxHashes).toContain(extra);
    expect((await placed.page.request.post(`/api/shopper/orders/${placed.number}/issue`, { headers: origin, data: { store: publicKey, reason: 'REFUND', body: 'Paid twice.' } })).status()).toBe(201);
    expect((await api.request.post(`/api/store/orders/${placed.number}/issue/propose`, { data: { outcome: 'REFUNDED', body: 'Returning the duplicate transfer.' } })).status()).toBe(200);
    expect((await placed.page.request.post(`/api/shopper/orders/${placed.number}/issue/answer`, { headers: origin, data: { store: publicKey, answer: 'confirm' } })).status()).toBe(200);
    await placed.page.goto('about:blank');
    await page.goto('/orders');
    await openOrderDetails(page, placed.number);
    const card = page.getByRole('article', { name: `Order #${placed.number}` });
    await card.getByRole('button', { name: 'Show conversation' }).click();
    await expect(card.getByText('Store reported a refund — no verified transaction recorded.')).toBeVisible();
    await card.getByRole('link', { name: 'View refund records for this issue' }).click();
    await card.getByRole('button', { name: 'Record a refund' }).click();
    await card.getByRole('combobox', { name: 'Payment to refund' }).click();
    await page.getByRole('option', { name: `Duplicate payment ${extra.slice(0, 8)}` }).click();
    await expect(async () => { await card.getByRole('button', { name: 'Prepare refund details' }).click(); await expect(card.getByLabel('Refund amount (USDC)')).toBeVisible(); }).toPass({ intervals: [5500], timeout: 20_000 });
    await card.getByRole('button', { name: 'Use full remaining amount' }).click();
    await expect(card.getByLabel('Refund amount (USDC)')).toHaveValue('20.00');
    await card.getByRole('button', { name: 'Continue to wallet checklist' }).click();
    await expect(card.getByText(TEST_USDC_ISSUER, { exact: true })).toBeVisible();
    await fakeHorizon.addPayment(api.request, { from: publicKey, to: buyer, hash: returned, memo: payment.memo, amount: '20', asset });
    await card.getByLabel('Refund transaction hash (after sending)').fill(returned);
    await verifyRefundRecord(card, 1);
    await expect(card.getByText('Paid more than once — refund due')).toHaveCount(0);
    await placed.page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(placed.page.getByText('Duplicate payment refunded', { exact: true })).toBeVisible();
    await expect(placed.page.getByText('Purchase payment refunded', { exact: true })).toHaveCount(0);
    await expect(placed.page.getByText('Paid twice — contact the store', { exact: true })).toHaveCount(0);

    // Real route authorization, not browser request stubs.
    const path = `/api/store/orders/${placed.number}/refunds`;
    const replay = { originalPaymentTxHash: extra, txHash: returned, amount: '20' };
    expect((await api.request.post(path, { data: replay })).status()).toBe(200);
    expect((await api.request.post(path, { headers: { Origin: 'https://foreign.example' }, data: replay })).status()).toBe(403);
    expect((await placed.page.request.get(path)).status()).toBe(401);
    await withOwner({ playwright, baseURL: baseURL! }, async (other) => {
      const res = await other.api.request.get(path); expect(res.status()).toBe(404); expect(res.headers()['cache-control']).toContain('no-store');
    });
    for (const dark of [false, true]) {
      await page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark);
    await waitForTransitions(page);
      const results = await new AxeBuilder({ page }).include(`#refunds-${placed.number}`).withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), `refund records axe (${dark ? 'dark' : 'light'})`).toEqual([]);
    }
    expect(await noHorizontalOverflow(page)).toBe(true);
  } finally { await placed.context.close(); }
});

test('partial refunds of one duplicate survive a Horizon outage and an expired session, with keyboard focus and announcements', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(180_000);
  const { page, api, publicKey, keypair } = owner;
  const buyer = Keypair.random().publicKey();
  const hash = () => Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
  const primary = hash(); const extra = hash();
  const product = await api.addProduct({ name: 'Duplicate refund item', priceAmount: 20, inventory: 10 });
  await api.saveDraft({ components: ordered([productGrid()]) }); await api.publish();
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), product.id, 1);
  try {
    const endpoint = `/api/shopper/orders/${placed.number}/payment?store=${publicKey}`;
    const { payment } = await (await placed.page.request.get(endpoint)).json();
    await fakeHorizon.addPayment(api.request, { from: buyer, to: publicKey, hash: primary, memo: payment.memo, amount: '20' });
    await expect.poll(async () => (await (await placed.page.request.get(endpoint)).json()).payment.paymentStatus, { intervals: [5500], timeout: 20_000 }).toBe('PAID');
    await fakeHorizon.addPayment(api.request, { from: buyer, to: publicKey, hash: extra, memo: payment.memo, amount: '20' });
    const origin = { Origin: new URL(baseURL!).origin };
    expect((await placed.page.request.post(`/api/shopper/orders/${placed.number}/payment`, { headers: origin, data: { store: publicKey, txHash: extra } })).status()).toBe(200);

    await installWallet(page, keypair);
    await page.goto('/orders');
    await openOrderDetails(page, placed.number);
    const card = page.getByRole('article', { name: `Order #${placed.number}` });
    const records = card.getByRole('list', { name: 'Verified refund transactions' }).getByRole('listitem');
    const amountField = card.getByLabel('Refund amount (XLM)');
    const hashField = card.getByLabel('Refund transaction hash (after sending)');
    const verify = card.getByRole('button', { name: 'Verify and record refund' });
    const verifyUntilRecorded = async (count: number) => {
      await expect(async () => {
        if ((await records.count()) < count && await verify.isVisible()) await verify.click({ timeout: 2_000 });
        await expect(records).toHaveCount(count);
      }).toPass({ intervals: [5500], timeout: 20_000 });
    };
    const toggle = card.getByRole('button', { name: 'Record a refund' });
    await toggle.focus(); await page.keyboard.press('Enter');
    await expect(card.getByRole('button', { name: 'Hide refund form' })).toHaveAttribute('aria-expanded', 'true');
    await card.getByRole('combobox', { name: 'Payment to refund' }).click();
    await page.getByRole('option', { name: `Duplicate payment ${extra.slice(0, 8)}` }).click();
    const prepare = async (remaining: string, amount: string) => {
      await expect(async () => {
        await card.getByRole('button', { name: 'Prepare refund details' }).click();
        await expect(card.getByText(`Up to ${remaining} XLM.`)).toBeVisible();
      }).toPass({ intervals: [5500], timeout: 20_000 });
      await amountField.fill(amount); await amountField.press('Enter');
      await expect(card.getByRole('heading', { name: 'Wallet checklist' })).toBeFocused();
    };

    // 1. Horizon is down while the first refund is checked: the error takes focus, the input stays, nothing is recorded.
    await prepare('20.00', '5');
    const first = hash();
    await fakeHorizon.addPayment(api.request, { from: publicKey, to: buyer, hash: first, memo: payment.memo, amount: '5' });
    await fakeHorizon.failTransaction(api.request, first, true);
    await hashField.fill(first);
    const alert = card.getByRole('alert');
    await expect(async () => {
      await hashField.press('Enter');
      await expect(alert).toHaveText('Refund not verified yet. Check the existing transaction before sending again.');
    }).toPass({ intervals: [5500], timeout: 20_000 });
    await expect(alert).toBeFocused();
    await expect(card.getByText('5 XLM', { exact: true })).toBeVisible(); await expect(hashField).toHaveValue(first);
    await reviewShot(page, 'refund owner 4 could not verify');
    await expect(card.getByText('No verified refund transaction recorded.')).toBeVisible();

    // Horizon recovers: the same submission records exactly once and is announced.
    await fakeHorizon.failTransaction(api.request, first, false);
    await verifyUntilRecorded(1);
    await expect(card.getByRole('status').filter({ hasText: 'Refund transaction verified and recorded.' })).toBeVisible();
    await expect(card.getByText(`Duplicate payment ${extra.slice(0, 8)}: Partially refunded: 5.00 of 20.00 (15.00 remaining)`)).toBeVisible();
    await expect(card.getByText('Paid more than once — refund due')).toBeVisible();
    await expect(card.getByText(`Duplicate payment ${extra.slice(0, 8)}: 15.00 XLM remaining`)).toBeVisible();

    // 2. A second partial refund of the same duplicate.
    await prepare('15.00', '7');
    const second = hash();
    await fakeHorizon.addPayment(api.request, { from: publicKey, to: buyer, hash: second, memo: payment.memo, amount: '7' });
    await hashField.fill(second);
    await verifyUntilRecorded(2);
    await expect(card.getByText(`Duplicate payment ${extra.slice(0, 8)}: Partially refunded: 12.00 of 20.00 (8.00 remaining)`)).toBeVisible();
    await placed.page.goto(`${await storefrontUrl(api)}/orders`);
    await expect(placed.page.getByText('Duplicate payment partially refunded', { exact: true })).toBeVisible();
    await expect(placed.page.getByText('Purchase payment refunded', { exact: true })).toHaveCount(0);
    await expect(placed.page.getByText('Partially refunded', { exact: true })).toHaveCount(0);

    // 3. The owner's session expires before the last refund is recorded: the input stays and nothing is recorded.
    await prepare('8.00', '8');
    const third = hash();
    await fakeHorizon.addPayment(api.request, { from: publicKey, to: buyer, hash: third, memo: payment.memo, amount: '8' });
    await hashField.fill(third);
    await page.context().clearCookies();
    await card.getByRole('button', { name: 'Verify and record refund' }).click();
    await expect(page.getByText(/Your session expired/)).toBeVisible();
    await expect(card.getByText('8 XLM', { exact: true })).toBeVisible(); await expect(hashField).toHaveValue(third);
    await reviewShot(page, 'refund owner 5 session expired');
    await expect(records).toHaveCount(2);
    const { refunds } = await (await api.request.get(`/api/store/orders/${placed.number}/refunds`)).json() as { refunds: { records: unknown[] } };
    expect(refunds.records).toHaveLength(2);

    // Verify wallet sits beside the error; the same submission then records, and the duplicate is no longer offered.
    await card.getByRole('button', { name: 'Verify wallet' }).click();
    await expect(hashField).toBeFocused(); await expect(hashField).toHaveValue(third);
    await expect(async () => {
      if (await hashField.isVisible()) await hashField.press('Enter', { timeout: 2000 });
      await expect(records).toHaveCount(3);
    }).toPass({ intervals: [5500], timeout: 20_000 });
    await expect(card.getByRole('combobox', { name: 'Payment to refund' })).toHaveText('Purchase payment');
    await card.getByRole('button', { name: `Cancel order #${placed.number}` }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('cancelling does not refund them. You will still owe 20.00 XLM');
    await reviewShot(page, 'refund owner 6 cancel a paid order');
    await dialog.getByRole('button', { name: 'Keep order' }).click();
    expect(await noHorizontalOverflow(page)).toBe(true);
  } finally { await placed.context.close(); }
});
