import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { adminCookies, adminEmail } from './helpers/admin';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { hero, openBuilder, ordered } from './helpers/blocks';
import { openStoreSettings } from './helpers/builder';
import { addBillingPolicies, removeBillingPolicies, setAccountPlan, setAdminCodeAge } from './helpers/db';
import { fakeHorizon } from './helpers/fakeHorizon';
import { noHorizontalOverflow } from './helpers/layout';
import { TEST_BILLING_ADDRESS, TEST_USDC_ISSUER } from './helpers/test-stellar';
import { installWallet } from './helpers/wallet';

// Plans apply only inside this past window, which this spec's requests reach through the test clock, so every other
// spec keeps running without plans.
const CLOCK = 'x-sorocart-test-now';
const IN_WINDOW = '1991-01-10T00:00:00.000Z';
let policies: string[] = [];
test.beforeAll(async () => {
  policies = await addBillingPolicies([
    { mode: 'REQUIRED', effectiveAt: new Date('1991-01-01T00:00:00.000Z') },
    { mode: 'OFF', effectiveAt: new Date('1991-03-01T00:00:00.000Z') },
  ]);
});
test.afterAll(async () => removeBillingPolicies(policies));

// Only the app's own API calls carry the clock: the fake Horizon would refuse the extra header.
async function useClock(page: Page): Promise<void> {
  await page.route('**/api/**', (route) => route.continue({ headers: { ...route.request().headers(), [CLOCK]: IN_WINDOW } }));
}

async function openPlan(page: Page) {
  await openBuilder(page, 1);
  const billing = (await openStoreSettings(page, 'Dashboard')).getByRole('region', { name: 'Merchant billing' });
  await expect(billing.getByRole('heading', { name: /plan/ }).first()).toBeVisible();
  return billing;
}

test('an owner at the product limit is asked to upgrade, pays from the wallet, and can add more', async ({ owner, request }) => {
  test.setTimeout(90_000);
  const { page, api, keypair, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Plan store')]) });
  for (let i = 1; i <= 10; i++) await api.addProduct({ name: `Item ${i}`, priceAmount: 1, inventory: 1 });
  await fakeHorizon.setAccount(request, publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  await fakeHorizon.setAccount(request, TEST_BILLING_ADDRESS, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  await installWallet(page, keypair);
  await useClock(page);

  const add = () => api.request.post('/api/store/products', { headers: { [CLOCK]: IN_WINDOW }, data: { name: 'Item 11', priceAmount: 1, priceAssetCode: 'XLM', inventory: 1 } });
  const refused = await add();
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: 'Your Free plan includes 10 products. Upgrade your plan to add more.', code: 'plan_limit' });

  const billing = await openPlan(page);
  await expect(billing.getByRole('heading', { name: /Free plan/ })).toBeVisible();
  await expect(billing.getByRole('progressbar', { name: 'Products' })).toHaveAttribute('aria-valuetext', '10 of 10');
  await expect(billing.getByText('Limit reached. Upgrade to add more.').first()).toBeVisible();
  expect(formatViolations(await unexpectedViolations(page, 'builder', KNOWN_EXCEPTIONS))).toEqual([]);
  await noHorizontalOverflow(page);

  await billing.getByRole('button', { name: 'Choose Standard' }).click();
  const dialog = page.getByRole('dialog', { name: 'Pay for Standard' });
  await expect(dialog).toContainText('9 USDC on Stellar Testnet for one month.');
  await dialog.getByRole('button', { name: 'Pay with Varial' }).click();
  await expect(billing.getByText('Payment received. Your plan is up to date.')).toBeVisible({ timeout: 20_000 });
  await expect(billing.getByRole('heading', { name: /Standard plan/ })).toBeVisible();
  await expect(billing.getByText('Paid until Feb 10, 1991 UTC.')).toBeVisible();
  await expect(billing.getByRole('progressbar', { name: 'Products' })).toHaveAttribute('aria-valuetext', '10 of 100');
  expect((await add()).status()).toBe(201);
});

test('an owner starts the free trial, and cancels and keeps a paid plan', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Trial store')]) });
  await useClock(page);
  let billing = await openPlan(page);
  await billing.getByRole('button', { name: 'Try free for 14 days' }).click();
  await expect(billing.getByText('Your trial ends on Jan 24, 1991 UTC. Your account then moves to Free.')).toBeVisible();
  await expect(billing.getByRole('button', { name: /Try free/ })).toHaveCount(0);

  await setAccountPlan(publicKey, { paidPlan: 'STANDARD', paidThrough: new Date('1991-02-01T00:00:00.000Z') });
  billing = await openPlan(page);
  await billing.getByRole('button', { name: 'Cancel plan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel your plan?' });
  await expect(dialog).toContainText('You keep your current plan until Feb 1, 1991 UTC.');
  await dialog.getByRole('button', { name: 'Cancel plan' }).click();
  await expect(billing.getByText('Your account moves to Free when the paid period ends.')).toBeVisible();
  await billing.getByRole('button', { name: 'Keep my current plan' }).click();
  await expect(billing.getByText('You are keeping your plan.')).toBeVisible();
});

test('an admin suspends an account: its store closes to shoppers, and reopens when restored', async ({ owner, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Suspended store')]) });
  await api.publish();
  const { stores } = await api.listStores();
  const context = await browser.newContext({ baseURL });
  try {
    await setAdminCodeAge(adminEmail(), 0);
    await context.addCookies(adminCookies());
    const admin = await context.newPage();
    const row = admin.getByRole('listitem').filter({ hasText: publicKey });
    await admin.goto('/admin');
    await admin.getByLabel('Search by store name, handle, wallet address or email').fill(publicKey);
    await admin.getByRole('button', { name: 'Search' }).click();
    const set = async (action: 'Suspend' | 'Restore') => {
      await row.getByText(`${action} this account`).click();
      await row.getByLabel('Reason for change').fill('Account review');
      await row.getByRole('button', { name: `${action} account` }).click();
    };
    const shopper = await context.newPage();
    await set('Suspend');
    await expect(row.getByText(/suspended/)).toBeVisible();
    await shopper.goto(`/s/${stores[0].handle}`);
    await expect(shopper.getByRole('heading', { name: 'This store is temporarily unavailable.' })).toBeVisible();
    expect((await api.request.post('/api/store/published', { data: { storeId: stores[0].id } })).status()).toBe(402);
    await set('Restore');
    await expect(row.getByText('Suspend this account')).toBeVisible();
    await shopper.reload();
    await expect(shopper.getByText('Suspended store', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
