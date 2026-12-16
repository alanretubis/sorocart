import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { AdminDashboardView } from '@/lib/platformAdmin/view';
import { request as playwrightRequest, type Locator } from '@playwright/test';
import { expect, requireBaseUrl, test } from './fixtures';
import { authenticate } from './helpers/auth';
import { adminCookies, adminEmail, emailedCode } from './helpers/admin';
import { cleanupAdminBilling, deletePlatformAdminAccount, seedPlatformAdmin, seedStatementFee, setAdminCodeAge } from './helpers/db';
import { hero, openBuilder } from './helpers/blocks';
import { openBuilderStoreMenu } from './helpers/builder';
import { noHorizontalOverflow } from './helpers/layout';
import { fakeGoogle } from './helpers/fakeGoogle';
import { fakeHorizon } from './helpers/fakeHorizon';
import { placeShopperOrderKeepingSession } from './helpers/shopper';
import { storeHandle } from './helpers/store';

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

test('an admin signs in at /admin with an emailed code and opens the dashboard on the project viewport', async ({ request, context, page, baseURL }) => {
  const origin = requireBaseUrl(baseURL);
  // A fresh admin per test: the app sends one code per address a minute.
  const address = `admin-${randomUUID()}@example.com`;
  const wallet = Keypair.random();
  await seedPlatformAdmin(address, wallet.publicKey());
  try {
    // A wallet sign-in on the admin account is not an admin session, in the API and on the page.
    const walletSession = await playwrightRequest.newContext({ baseURL: origin });
    try {
      await context.addCookies(await authenticate(walletSession, wallet, origin));
      const refused = await walletSession.get(url);
      expect(refused.status()).toBe(403);
      expect((await refused.json()).error).toBe('This account does not have platform admin access.');
    } finally {
      await walletSession.dispose();
    }

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Platform admin' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toContainText('does not have platform admin access');
    await expect(page.getByRole('tab', { name: 'Audit log' })).toHaveCount(0);

    // The same account then signs in by email on this page and gets the dashboard.
    const signIn = page.getByRole('region', { name: 'Sign in by email' });
    await signIn.getByLabel('Admin email address').fill(` ${address.toUpperCase()} `);
    await signIn.getByRole('button', { name: 'Email me a code' }).click();
    const codeInput = signIn.getByLabel('Sign-in code');
    await expect(codeInput).toBeVisible();
    const code = await emailedCode(request, address);
    await codeInput.fill(code === '00000000' ? '00000001' : '00000000');
    await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(signIn.getByRole('alert')).toContainText('invalid or expired');
    await codeInput.fill(code);
    await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Billing settings' })).toBeVisible();
    await expect(page.getByText(`Signed in as ${address}`)).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Admin email address')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toHaveCount(0);
    expect((await page.request.get(url)).status()).toBe(401);
  } finally {
    await deletePlatformAdminAccount(address);
  }
});

test('after one emailed code an admin uses Google on that browser, and a high-impact change asks for a new code', async ({ context, page, browser, baseURL }) => {
  const origin = requireBaseUrl(baseURL);
  const address = `admin-${randomUUID()}@gmail.com`;
  await seedPlatformAdmin(address);
  const enterCode = async (scope: Locator) => {
    await scope.getByRole('button', { name: 'Email me a code' }).click();
    await expect(scope.getByLabel('Sign-in code')).toBeVisible();
    await scope.getByLabel('Sign-in code').fill(await emailedCode(page.request, address));
    await scope.getByRole('button', { name: 'Confirm' }).click();
  };
  try {
    // Google alone does not open a browser that has not been confirmed.
    await fakeGoogle.setIdentity(context.request, { sub: `g-${randomUUID()}`, email: address });
    await page.goto('/admin');
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    const confirm = page.getByRole('region', { name: 'Confirm this browser' });
    await expect(confirm).toBeVisible();
    await expect(page).toHaveURL(`${origin}/admin`);
    const refused = await page.request.get(url);
    expect(refused.status()).toBe(403);
    expect((await refused.json()).code).toBe('admin_code_required');
    expect(await noHorizontalOverflow(page)).toBe(true);
    await enterCode(confirm);
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();

    // Signed out and back in with Google only.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();

    // The session alone is no use in another browser.
    const elsewhere = await browser.newContext({ baseURL: origin });
    try {
      await elsewhere.addCookies((await context.cookies()).filter((cookie) => !cookie.name.endsWith('admin-browser')));
      expect((await elsewhere.request.get(url)).status()).toBe(403);
    } finally {
      await elsewhere.close();
    }

    // The code is now 20 minutes old. Closing the request changes nothing; entering a code lets the change through.
    // A policy that is not scheduled keeps this test off the billing settings other tests share.
    await setAdminCodeAge(address, 20);
    const cancel = { headers: { Origin: origin }, data: { action: 'cancelPolicy', id: 'none', reason: 'e2e' } };
    expect((await page.request.post(url, cancel)).status()).toBe(403);
    await page.getByRole('tab', { name: 'Billing settings' }).click();
    const form = page.getByRole('group', { name: 'Plan settings' });
    // Refused by the server once the code is accepted, so the shared settings stay as they are.
    await form.getByLabel('Stellar address that receives plan payments').fill('not-an-address');
    await form.getByLabel('Reason for change').fill('e2e');
    await form.getByRole('button', { name: 'Save plan settings' }).click();
    const dialog = page.getByRole('dialog', { name: "Confirm it's you" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(form.getByRole('alert')).toContainText('Not saved');
    await form.getByRole('button', { name: 'Save plan settings' }).click();
    await enterCode(dialog);
    await expect(dialog).toHaveCount(0);
    await expect(form.getByRole('alert')).toContainText('Enter a Stellar public address');
    expect((await page.request.post(url, cancel)).status()).toBe(409);
  } finally {
    await deletePlatformAdminAccount(address);
  }
});

test('an admin manages plans and subscription records and can then switch to commissions', async ({ owner, browser, playwright, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Billing policy is shared; the mobile project covers authorized access.');
  test.setTimeout(180_000);
  const origin = requireBaseUrl(baseURL);
  const tag = `Billing QA ${randomUUID()}`;
  const planName = 'Starter membership';
  const renewal = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const ownerStoreId = await owner.api.saveDraft({ components: [hero('admin-merchant', 'Merchant billing QA')] });
  await owner.api.publish();
  const context = await browser.newContext({ baseURL: origin });
  // The admin's API calls: same session as the browser context, and an Origin header like the app's own requests.
  const adminApi = await playwright.request.newContext({
    baseURL: origin, extraHTTPHeaders: { Origin: origin }, storageState: { cookies: adminCookies(), origins: [] },
  });
  try {
    await setAdminCodeAge(adminEmail(), 0);
    await context.addCookies(adminCookies());
    const page = await context.newPage();
    await page.goto('/admin');
    await page.getByRole('tab', { name: 'Billing settings' }).click();
    await page.getByLabel('Billing mode').selectOption('SUBSCRIPTIONS');
    await page.getByRole('group', { name: 'Change billing mode' }).getByLabel('Reason for change').fill(`${tag} enable subscriptions`);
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
    await page.getByLabel('Search by store name, handle, wallet address or email').fill(owner.publicKey);
    await page.getByRole('button', { name: 'Search' }).click();
    const ownStore = page.getByRole('listitem').filter({ hasText: owner.publicKey });
    await ownStore.getByRole('button', { name: 'Add subscription' }).click();
    const add = page.getByRole('group', { name: /Add subscription for/ });
    await add.getByLabel('Plan', { exact: true }).selectOption({ label: `${planName} · $12.50 · Monthly` });
    await add.getByLabel('Next renewal date (UTC)').fill(renewal);
    await add.getByLabel('Reason for change').fill(`${tag} enroll merchant`);
    await add.getByRole('button', { name: 'Add subscription' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: owner.publicKey }).getByText('$12.50 · Monthly · Active')).toBeVisible();

    expect((await adminApi.post(url, { headers: { Origin: 'https://example.com' }, data: { action: 'savePolicy' } })).status()).toBe(403);
    const commission = { action: 'savePolicy', mode: 'COMMISSION', commission: '2.5', effectiveDate: '', reason: `${tag} commission` };
    const blocked = await adminApi.post(url, { data: commission });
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
    // Another account (the admin's) naming the merchant's store is refused like an unknown store, and enrolls nothing.
    const foreign = await adminApi.post(billingUrl, { headers: { Origin: origin }, data: { ...plan, storeId: ownerStoreId } });
    expect(foreign.status()).toBe(404);
    expect((await foreign.json()).error).toBe('Store not found.');
    await billing.getByRole('radio', { name: `${planName} · $12.50 · Monthly` }).check();
    const enrollment = merchant.waitForResponse((response) => response.url().endsWith(billingUrl) && response.request().method() === 'POST');
    await billing.getByRole('button', { name: 'Enroll in plan' }).click();
    expect((await enrollment).status()).toBe(201);
    await expect(billing.getByText('$12.50 · Monthly · Active')).toBeVisible();
    expect((await merchant.request.post(billingUrl, { headers: { Origin: origin }, data: {
      ...plan, ownerWallet: owner.publicKey,
    } })).status()).toBe(409);
    const dashboard = await adminApi.get(url);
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
    const duplicate = await adminApi.post(url, { data: {
      action: 'issueInvoice', id: subscription.id, storeId: ownerStoreId, periodStart: subscription.startsAt.slice(0, 10), reason: `${tag} duplicate invoice`,
    } });
    expect(duplicate.status()).toBe(409);
    expect((await adminApi.get(billingUrl).then((response) => response.json())).invoices).toEqual([]);
    await merchant.getByRole('tab', { name: 'Identity', exact: true }).click();
    await merchant.getByRole('tab', { name: 'Dashboard', exact: true }).click();
    await expect(billing.getByText(`${planName} · $12.50 · Issued`)).toBeVisible();

    await page.getByRole('tab', { name: 'Invoices' }).click();
    const invoice = page.getByRole('listitem').filter({ hasText: owner.publicKey });
    const { invoices } = await adminApi.get(url).then((response) => response.json()) as AdminDashboardView;
    const issued = invoices.items.find((entry) => entry.subscription.store.user.publicKey === owner.publicKey);
    if (!issued) throw new Error('The issued invoice is missing from the admin dashboard.');
    const receivedOn = new Date().toISOString().slice(0, 10);
    await invoice.getByText('Record a received payment', { exact: true }).click();
    const payment = invoice.getByRole('group', { name: 'Record invoice payment' });
    await payment.getByLabel('Amount received in USD').fill('5.00');
    await payment.getByLabel('Payment reference').fill('Receipt one');
    await payment.getByLabel('Received date (UTC)').fill(receivedOn);
    await payment.getByLabel('Reason for change').fill(`${tag} record partial payment`);
    await payment.getByRole('button', { name: 'Record payment' }).click();
    await expect(invoice.getByText('Recorded payments $5.00 · Balance due $7.50')).toBeVisible();
    const attempt = { action: 'recordInvoicePayment', id: issued.id, storeId: ownerStoreId, receivedOn, reason: `${tag} rejected payment` };
    expect((await adminApi.post(url, { data: { ...attempt, amount: '1.00', reference: 'Receipt one' } })).status()).toBe(409);
    expect((await adminApi.post(url, { data: { ...attempt, amount: '7.51', reference: 'Overpayment' } })).status()).toBe(409);
    expect((await adminApi.post(url, { data: { action: 'voidInvoice', id: issued.id, storeId: ownerStoreId, reason: `${tag} premature void` } })).status()).toBe(409);
    await payment.getByLabel('Amount received in USD').fill('7.50');
    await payment.getByLabel('Payment reference').fill('Receipt two');
    await payment.getByLabel('Received date (UTC)').fill(receivedOn);
    await payment.getByLabel('Reason for change').fill(`${tag} record remaining payment`);
    await payment.getByRole('button', { name: 'Record payment' }).click();
    await expect(invoice.getByText(`${planName} · $12.50 · Paid`)).toBeVisible();
    await merchant.getByRole('tab', { name: 'Identity', exact: true }).click();
    await merchant.getByRole('tab', { name: 'Dashboard', exact: true }).click();
    await expect(billing.getByText('Recorded payments $12.50 · Balance due $0.00')).toBeVisible();

    await invoice.getByText('Payment history', { exact: true }).click();
    for (const reference of ['Receipt one', 'Receipt two']) {
      const row = invoice.getByRole('listitem').filter({ hasText: reference });
      await row.getByText('Reverse this payment record', { exact: true }).click();
      await row.getByLabel('Reason for change').fill(`${tag} reverse ${reference}`);
      await row.getByRole('button', { name: 'Reverse payment' }).click();
      await expect(row.getByText(/Reversed$/, { exact: false })).toBeVisible();
    }
    await expect(invoice.getByText('Recorded payments $0.00 · Balance due $12.50')).toBeVisible();
    await invoice.getByText('Void this invoice', { exact: true }).click();
    const voidInvoice = invoice.getByRole('group', { name: 'Void invoice', exact: true });
    await voidInvoice.getByLabel('Reason for change').fill(`${tag} void invoice`);
    await voidInvoice.getByRole('button', { name: 'Void invoice', exact: true }).click();
    await expect(invoice.getByText(`${planName} · $12.50 · Voided`)).toBeVisible();

    expect((await adminApi.post(url, { data: {
      action: 'updateSubscription', id: subscription.id, storeId: ownerStoreId, status: 'CANCELED', renewalDate: '', reason: `${tag} close self-enrollment`,
    } })).ok()).toBe(true);

    await page.getByRole('tab', { name: 'Billing settings' }).click();
    await page.getByLabel('Billing mode').selectOption('COMMISSION');
    await page.getByLabel('Commission percent').fill('2.50');
    await page.getByRole('group', { name: 'Change billing mode' }).getByLabel('Reason for change').fill(commission.reason);
    await page.getByRole('button', { name: 'Save billing mode' }).click();
    await expect(page.getByText('Commission (2.5%)')).toBeVisible();
    await page.getByLabel('Billing mode').selectOption('OFF');
    await page.getByLabel('Effective date (UTC)').fill(renewal);
    await page.getByRole('group', { name: 'Change billing mode' }).getByLabel('Reason for change').fill(`${tag} schedule off`);
    await page.getByRole('button', { name: 'Save billing mode' }).click();
    await expect(page.getByText(/Scheduled for .*Billing off/)).toBeVisible();
    await page.getByRole('group', { name: 'Cancel scheduled change' }).getByLabel('Reason for change').fill(`${tag} cancel scheduled change`);
    await page.getByRole('button', { name: 'Cancel schedule' }).click();
    await expect(page.getByText(/Scheduled for .*Billing off/)).toHaveCount(0);
    await expect(page.getByText('Commission (2.5%)')).toBeVisible();
    await page.getByRole('tab', { name: 'Audit log' }).click();
    await expect(page.getByText(commission.reason, { exact: true })).toBeVisible();
    await expect(page.getByText(`${tag} record partial payment`, { exact: true })).toBeVisible();
    await expect(page.getByText(`${tag} reverse Receipt one`, { exact: true })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: owner.publicKey })
      .getByText('Store owner opted in', { exact: true })).toBeVisible();

    const product = await owner.api.addProduct({ name: 'Commission example', priceAmount: 10, inventory: 5 });
    const order = await placeShopperOrderKeepingSession(browser, origin, testInfo.project.use, await storeHandle(owner.api), product.id, 1);
    try {
      const paymentUrl = `/api/shopper/orders/${order.number}/payment?store=${owner.publicKey}`;
      const { payment } = await order.page.request.get(paymentUrl).then((response) => response.json());
      const buyer = Keypair.random().publicKey();
      const incoming = Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
      await fakeHorizon.addPayment(owner.api.request, { from: buyer, to: owner.publicKey, hash: incoming, memo: payment.memo, amount: '20' });
      await expect.poll(async () => (await order.page.request.get(paymentUrl).then((response) => response.json())).payment.paymentStatus,
        { timeout: 20_000, intervals: [1000] }).toBe('PAID');

      await page.getByRole('tab', { name: 'Commissions' }).click();
      await page.getByLabel('Store or wallet').fill(owner.publicKey);
      await page.getByLabel('Asset').selectOption('XLM');
      await page.getByRole('button', { name: 'Filter commissions' }).click();
      const ledger = page.getByRole('tabpanel', { name: 'Commissions' });
      await expect(ledger.getByText(`Order #${order.number} · 0.25 XLM net commission`)).toBeVisible();
      expect((await adminApi.get(billingUrl).then((response) => response.json())).commissions).toEqual([]);

      const refundHash = Buffer.from(Keypair.random().rawPublicKey()).toString('hex');
      await fakeHorizon.addPayment(owner.api.request, { from: owner.publicKey, to: buyer, hash: refundHash, memo: payment.memo, amount: '15' });
      const refund = await owner.api.request.post(`/api/store/orders/${order.number}/refunds`, {
        data: { originalPaymentTxHash: incoming, txHash: refundHash, amount: '15' },
      });
      expect(refund.status()).toBe(201);
      await page.getByRole('button', { name: 'Filter commissions' }).click();
      await expect(ledger.getByText(`Order #${order.number} · 0.125 XLM net commission`)).toBeVisible();
      await ledger.getByText('Commission details', { exact: true }).click();
      await expect(ledger.getByText(/0.125 XLM credit/)).toBeVisible();
      await merchant.getByRole('tab', { name: 'Identity', exact: true }).click();
      await merchant.getByRole('tab', { name: 'Dashboard', exact: true }).click();
      await expect(billing.getByText(`Order #${order.number} · 0.125 XLM net commission`)).toBeVisible();
    } finally {
      await order.close();
    }
  } finally {
    await context.close();
    await adminApi.dispose();
    await cleanupAdminBilling(adminEmail(), owner.publicKey, tag);
  }
});

// Runs with MAX_STORES_PER_OWNER=2 (playwright.config.ts).
test('an owner with two stores is listed per store, and a statement for store 2 changes only store 2', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const origin = requireBaseUrl(baseURL);
  const tag = `Per-store QA ${randomUUID()}`;
  const firstId = await owner.api.saveDraft({ components: [hero('per-store-first', 'Per-store first')] });
  const first = await owner.api.handle();
  const second = await owner.api.createStore('Per-store second', `second-${randomUUID().slice(0, 8)}`);
  const now = new Date();
  const paidAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
  const month = paidAt.toISOString().slice(0, 7);
  await seedStatementFee(owner.publicKey, paidAt, '0.25', firstId);
  await seedStatementFee(owner.publicKey, paidAt, '0.5', second.id);
  const { viewport, hasTouch, isMobile } = testInfo.project.use;
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch, isMobile });
  const statementsUrl = '/api/admin/statements';
  const ownerStatements = (storeId: string) => owner.api.request.get(`/api/store/billing/statements?storeId=${storeId}`)
    .then((response) => response.json() as Promise<{ statements: { netAmount: string }[] }>);
  try {
    await setAdminCodeAge(adminEmail(), 0);
    await context.addCookies(adminCookies());
    const post = (data: Record<string, string>) => context.request.post(statementsUrl, { headers: { Origin: origin }, data });
    // A wallet alone never chooses a store for an admin write; an unknown store is not found.
    const walletOnly = await post({ action: 'preview', wallet: owner.publicKey, asset: 'XLM', month });
    expect(walletOnly.status()).toBe(400);
    expect((await walletOnly.json()).error).toBe('Choose a store.');
    const unknown = await post({ action: 'preview', storeId: 'no-such-store', asset: 'XLM', month });
    expect(unknown.status()).toBe(404);
    expect((await unknown.json()).error).toBe('Store not found.');

    const page = await context.newPage();
    await page.goto('/admin');
    await page.getByLabel('Search by store name, handle, wallet address or email').fill(owner.publicKey);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const rows = page.getByRole('tabpanel', { name: 'Stores' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    const firstRow = rows.filter({ hasText: first });
    const secondRow = rows.filter({ hasText: second.handle });
    await expect(firstRow.getByText(owner.publicKey)).toBeVisible();
    await expect(secondRow.getByText(owner.publicKey)).toBeVisible();
    await expect(secondRow.getByText('Per-store second', { exact: true })).toBeVisible();

    await page.getByLabel('Search by store name, handle, wallet address or email').fill(second.handle);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(rows).toHaveCount(1);
    await secondRow.getByRole('button', { name: 'Prepare statement' }).click();

    const statements = page.getByRole('region', { name: 'Commission statements' });
    await expect(statements.getByText(second.handle, { exact: true })).toBeVisible();
    await statements.getByLabel('Billing month (UTC)').fill(month);
    await statements.getByRole('button', { name: 'Preview statement', exact: true }).click();
    await expect(statements.getByRole('heading', { name: `Per-store second · ${month} · 1 entries` })).toBeVisible();
    const issue = statements.getByRole('group', { name: 'Issue this statement' });
    await issue.getByLabel('Reason for change').fill(`${tag} issue store 2`);
    await issue.getByRole('button', { name: 'Issue statement' }).click();
    await expect(statements.getByText('Statement issued.', { exact: true })).toBeVisible();
    const card = statements.getByRole('listitem').filter({ hasText: second.handle })
      .filter({ has: page.getByRole('heading', { name: `${month} · XLM · Due`, exact: true }) });
    await expect(card.getByText('Recorded payments 0 XLM · Balance due 0.5 XLM')).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);

    expect((await ownerStatements(second.id)).statements.map((row) => row.netAmount)).toEqual(['0.5']);
    expect((await ownerStatements(firstId)).statements).toEqual([]);
  } finally {
    await context.close();
    await cleanupAdminBilling(adminEmail(), owner.publicKey, tag);
  }
});
