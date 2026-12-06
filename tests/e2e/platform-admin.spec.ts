import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { AdminDashboardView } from '@/lib/platformAdmin/view';
import { expect, requireBaseUrl, test } from './fixtures';
import { authenticate } from './helpers/auth';
import { cleanupAdminBilling } from './helpers/db';
import { hero, openBuilder } from './helpers/blocks';
import { openBuilderStoreMenu } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';

const url = '/api/admin';
const billingUrl = '/api/store/billing';

test('store ownership and signed-out browsing grant no platform admin access', async ({ request, owner }) => {
  expect((await request.get(url)).status()).toBe(401);
  expect((await request.get(billingUrl)).status()).toBe(401);
  const denied = await owner.api.request.get(url);
  expect(denied.status()).toBe(403);
  expect(denied.headers()['cache-control']).toBe('private, no-store');
  expect((await owner.api.request.post(url, { data: { action: 'savePolicy' } })).status()).toBe(403);
  await owner.page.goto('/admin');
  await expect(owner.page.getByRole('main').getByRole('alert')).toContainText('does not have platform admin access');
  await expect(owner.page.getByRole('tab', { name: 'Audit log' })).toHaveCount(0);
});

function adminKey() {
  const key = process.env.E2E_PLATFORM_ADMIN_KEY;
  if (!key) throw new Error('The Playwright admin fixture was not initialized.');
  return Keypair.fromSecret(key);
}

test('an approved admin can open the dashboard on the project viewport', async ({ request, context, page, baseURL }) => {
  const origin = requireBaseUrl(baseURL);
  await context.addCookies(await authenticate(request, adminKey(), origin));
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Platform admin' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Billing settings' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('an admin manages plans and subscription records and can then switch to commissions', async ({ request, owner, browser, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Billing policy is shared; the mobile project covers authorized access.');
  test.setTimeout(120_000);
  const origin = requireBaseUrl(baseURL);
  const wallet = adminKey();
  const tag = `Billing QA ${randomUUID()}`;
  const planName = 'Starter membership';
  const renewal = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  await owner.api.saveDraft({ components: [hero('admin-merchant', 'Merchant billing QA')] });
  await owner.api.publish();
  const context = await browser.newContext({ baseURL: origin });
  try {
    await context.addCookies(await authenticate(request, wallet, origin));
    const page = await context.newPage();
    await page.goto('/admin');
    await page.getByRole('tab', { name: 'Billing settings' }).click();
    await page.getByLabel('Billing mode').selectOption('SUBSCRIPTIONS');
    await page.getByLabel('Reason for change').fill(`${tag} enable subscriptions`);
    await page.getByRole('button', { name: 'Save billing mode' }).click();
    await expect(page.getByText('Optional subscriptions', { exact: true }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Plans' }).click();
    const createPlan = page.getByRole('group', { name: 'Create a plan' });
    await createPlan.getByLabel('Plan name').fill(planName);
    await createPlan.getByLabel('Price in USD').fill('12.50');
    await createPlan.getByLabel('Reason for change').fill(`${tag} create plan`);
    await createPlan.getByRole('button', { name: 'Create plan' }).click();
    await expect(page.getByText(planName, { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Stores', exact: true }).click();
    await page.getByLabel('Search by store name or wallet address').fill(owner.publicKey);
    await page.getByRole('button', { name: 'Search' }).click();
    const ownStore = page.getByRole('listitem').filter({ hasText: owner.publicKey });
    await ownStore.getByRole('button', { name: 'Add subscription' }).click();
    const add = page.getByRole('group', { name: /Add subscription for/ });
    await add.getByLabel('Plan', { exact: true }).selectOption({ label: `${planName} · $12.50 · Monthly` });
    await add.getByLabel('Next renewal date (UTC)').fill(renewal);
    await add.getByLabel('Reason for change').fill(`${tag} enroll merchant`);
    await add.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: owner.publicKey }).getByText('$12.50 · Monthly · Active')).toBeVisible();

    expect((await request.post(url, { headers: { Origin: 'https://example.com' }, data: { action: 'savePolicy' } })).status()).toBe(403);
    const commission = { action: 'savePolicy', mode: 'COMMISSION', commission: '2.5', effectiveDate: '', reason: `${tag} commission` };
    const blocked = await request.post(url, { data: commission });
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).error).toContain('End active and paused subscriptions');

    await page.getByRole('listitem').filter({ hasText: owner.publicKey }).getByRole('button', { name: 'Manage record' }).click();
    const record = page.getByRole('group', { name: `Manage ${planName} subscription` });
    await record.getByLabel('Subscription status').selectOption('CANCELED');
    await record.getByLabel('Reason for change').fill(`${tag} end subscription`);
    await record.getByRole('button', { name: 'Save subscription record' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: owner.publicKey }).getByText('$12.50 · Monthly · Canceled')).toBeVisible();

    const merchant = owner.page;
    await openBuilder(merchant, 1);
    await openBuilderStoreMenu(merchant);
    await merchant.getByRole('button', { name: 'Store settings', exact: true }).click();
    await merchant.getByRole('tab', { name: 'Dashboard' }).click();
    const billing = merchant.getByRole('region', { name: 'Merchant billing' });
    const billingResponse = await merchant.request.get(billingUrl);
    expect(billingResponse.headers()['cache-control']).toBe('private, no-store');
    const plan = (await billingResponse.json()).plans.find((candidate: { name: string }) => candidate.name === planName);
    expect((await merchant.request.post(billingUrl, { headers: { Origin: origin }, data: {
      ...plan, ownerWallet: owner.publicKey, priceCents: 1,
    } })).status()).toBe(409);
    expect((await merchant.request.post(billingUrl, { headers: { Origin: origin }, data: {
      ...plan, ownerWallet: wallet.publicKey(),
    } })).status()).toBe(403);
    await billing.getByRole('radio', { name: `${planName} · $12.50 · Monthly` }).check();
    const enrollment = merchant.waitForResponse((response) => response.url().endsWith(billingUrl) && response.request().method() === 'POST');
    await billing.getByRole('button', { name: 'Enroll in plan' }).click();
    expect((await enrollment).status()).toBe(201);
    await expect(billing.getByText('$12.50 · Monthly · Active')).toBeVisible();
    expect((await merchant.request.post(billingUrl, { headers: { Origin: origin }, data: {
      ...plan, ownerWallet: owner.publicKey,
    } })).status()).toBe(409);
    const dashboard = await request.get(url);
    expect(dashboard.ok()).toBe(true);
    const { subscriptions } = await dashboard.json() as AdminDashboardView;
    const subscription = subscriptions.items.find((entry) => entry.store.user.publicKey === owner.publicKey && entry.status === 'ACTIVE');
    if (!subscription) throw new Error('The enrolled subscription is missing from the admin dashboard.');

    await page.reload();
    await page.getByRole('tab', { name: 'Subscriptions' }).click();
    await page.getByRole('listitem').filter({ hasText: owner.publicKey }).filter({ hasText: 'Active' })
      .getByRole('button', { name: 'Manage record' }).click();
    const issue = page.getByRole('group', { name: 'Record a subscription invoice' });
    await issue.getByLabel('Reason for change').fill(`${tag} issue invoice`);
    await issue.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(issue.getByRole('status')).toHaveText('Saved.');
    const duplicate = await request.post(url, { data: {
      action: 'issueInvoice', id: subscription.id, periodStart: subscription.startsAt.slice(0, 10), reason: `${tag} duplicate invoice`,
    } });
    expect(duplicate.status()).toBe(409);
    expect((await request.get(billingUrl).then((response) => response.json())).invoices).toEqual([]);
    await merchant.getByRole('tab', { name: 'Theme', exact: true }).click();
    await merchant.getByRole('tab', { name: 'Dashboard', exact: true }).click();
    await expect(billing.getByText(`${planName} · $12.50 · Issued`)).toBeVisible();

    await page.getByRole('tab', { name: 'Invoices' }).click();
    const invoice = page.getByRole('listitem').filter({ hasText: owner.publicKey });
    await invoice.getByText('Void this invoice', { exact: true }).click();
    await invoice.getByLabel('Reason for change').fill(`${tag} void invoice`);
    await invoice.getByRole('button', { name: 'Void invoice' }).click();
    await expect(invoice.getByText(`${planName} · $12.50 · Voided`)).toBeVisible();

    expect((await request.post(url, { data: {
      action: 'updateSubscription', id: subscription.id, status: 'CANCELED', renewalDate: '', reason: `${tag} close self-enrollment`,
    } })).ok()).toBe(true);

    await page.getByRole('tab', { name: 'Billing settings' }).click();
    await page.getByLabel('Billing mode').selectOption('COMMISSION');
    await page.getByLabel('Commission percent').fill('2.50');
    await page.getByLabel('Reason for change').fill(commission.reason);
    await page.getByRole('button', { name: 'Save billing mode' }).click();
    await expect(page.getByText('Commission (2.5%)')).toBeVisible();
    await page.getByLabel('Billing mode').selectOption('OFF');
    await page.getByLabel('Effective date (UTC)').fill(renewal);
    await page.getByLabel('Reason for change').fill(`${tag} schedule off`);
    await page.getByRole('button', { name: 'Save billing mode' }).click();
    await expect(page.getByText(/Scheduled for .*Billing off/)).toBeVisible();
    await page.getByLabel('Reason for change').fill(`${tag} cancel scheduled change`);
    await page.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(page.getByText(/Scheduled for .*Billing off/)).toHaveCount(0);
    await expect(page.getByText('Commission (2.5%)')).toBeVisible();
    await page.getByRole('tab', { name: 'Audit log' }).click();
    await expect(page.getByText(commission.reason, { exact: true })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: owner.publicKey })
      .getByText('Store owner opted in', { exact: true })).toBeVisible();
  } finally {
    await context.close();
    await cleanupAdminBilling(wallet.publicKey(), owner.publicKey, tag);
  }
});
