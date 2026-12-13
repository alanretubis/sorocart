import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { expect, requireBaseUrl, test } from './fixtures';
import { authenticate } from './helpers/auth';
import { hero, openBuilder } from './helpers/blocks';
import { openStoreSettings } from './helpers/builder';
import { cleanupAdminBilling, seedStatementCredit, seedStatementFee } from './helpers/db';
import { noHorizontalOverflow } from './helpers/layout';

const adminUrl = '/api/admin/statements';
const merchantUrl = '/api/store/billing/statements';

function postingMonth(monthsBack: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 15));
}

test('issues fixed statements, carries late credits and reconciles owner-visible balances', async ({ owner, request, browser, baseURL }, testInfo) => {
  test.setTimeout(150_000);
  const secret = process.env.E2E_PLATFORM_ADMIN_KEY;
  if (!secret) throw new Error('The Playwright admin fixture was not initialized.');
  const admin = Keypair.fromSecret(secret);
  const origin = requireBaseUrl(baseURL);
  const headers = { Origin: origin };
  const tag = `Statement QA ${randomUUID()}`;
  const { viewport, hasTouch, isMobile } = testInfo.project.use;
  const context = await browser.newContext({ baseURL: origin, viewport, hasTouch, isMobile });
  try {
    expect((await request.get(merchantUrl)).status()).toBe(401);
    expect((await owner.api.request.get(adminUrl)).status()).toBe(403);
    await context.addCookies(await authenticate(request, admin, origin));
    const storeId = await owner.api.saveDraft({ components: [hero('statement-merchant', 'Statement merchant')] });
    const firstDate = postingMonth(3);
    const source = await seedStatementFee(owner.publicKey, firstDate, '0.25');
    const firstMonth = firstDate.toISOString().slice(0, 7);
    const base = { storeId, asset: 'XLM' };
    const post = (data: Record<string, string>) => context.request.post(adminUrl, { headers, data });
    const issueLastMonth = async (monthDate: Date) => {
      const month = monthDate.toISOString().slice(0, 7);
      const response = await post({ action: 'preview', ...base, month });
      expect(response.ok()).toBe(true);
      const draft = await response.json();
      const payload = { action: 'issue', ...base, month, token: draft.token, reason: `${tag} issue ${month}` };
      const results = await Promise.all([post(payload), post(payload)]);
      expect(results.map((response) => response.status()).sort()).toEqual([200, 409]);
      return draft;
    };

    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    owner.page.setDefaultTimeout(15_000);
    await page.goto('/admin');
    await page.getByLabel('Search by store name, handle or wallet address').fill(owner.publicKey);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: owner.publicKey }).getByRole('button', { name: 'Prepare statement' }).click();
    const statements = page.getByRole('region', { name: 'Commission statements' });
    await statements.getByLabel('Billing month (UTC)').fill(firstMonth);
    await statements.getByRole('button', { name: 'Preview statement', exact: true }).click();
    const issue = statements.getByRole('group', { name: 'Issue this statement' });
    await expect(issue).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= (visualViewport?.width ?? innerWidth) + 1)).toBe(true);
    await statements.getByRole('button', { name: 'Preview statement lines' }).click();
    await expect(statements.getByText('Commission fee · Order #1 · 0.25 XLM')).toBeVisible();
    await seedStatementFee(owner.publicKey, firstDate, '0.01');
    await issue.getByLabel('Reason for change').fill(`${tag} stale preview`);
    await issue.getByRole('button', { name: 'Issue statement' }).click();
    await expect(issue.getByRole('alert')).toContainText('Preview it again');
    await statements.getByRole('button', { name: 'Preview statement', exact: true }).click();
    await issue.getByLabel('Reason for change').fill(`${tag} issue initial`);
    await issue.getByRole('button', { name: 'Issue statement' }).click();
    const card = statements.getByRole('listitem').filter({ has: page.getByRole('heading', { name: `${firstMonth} · XLM · Due`, exact: true }) });
    await expect(card.getByText('Recorded payments 0 XLM · Balance due 0.26 XLM')).toBeVisible();
    expect((await post({ action: 'preview', ...base, month: firstMonth })).status()).toBe(409);
    const listed = await owner.api.request.get(merchantUrl);
    expect(listed.headers()['cache-control']).toBe('private, no-store');
    const { id } = (await listed.json()).statements[0];
    expect((await context.request.get(`${merchantUrl}?id=${id}`)).status()).toBe(404);

    await card.getByText('Record a received payment', { exact: true }).click();
    const payment = card.getByRole('group', { name: 'Record statement payment' });
    const receivedOn = new Date().toISOString().slice(0, 10);
    await payment.getByLabel('Amount received (XLM)').fill('0.1');
    await payment.getByLabel('Payment reference').fill(`${tag} receipt`);
    await payment.getByLabel('Received date (UTC)').fill(receivedOn);
    await payment.getByLabel('Reason for change').fill(`${tag} record payment`);
    await payment.getByRole('button', { name: 'Record payment' }).click();
    const partial = statements.getByRole('listitem').filter({ has: page.getByRole('heading', { name: `${firstMonth} · XLM · Partially paid`, exact: true }) });
    await expect(partial.getByText('Recorded payments 0.1 XLM · Balance due 0.16 XLM')).toBeVisible();
    const record = { action: 'recordPayment', id, storeId, receivedOn, reason: `${tag} rejected payment` };
    expect((await post({ ...record, amount: '0.01', reference: `${tag} receipt` })).status()).toBe(409);
    expect((await post({ ...record, amount: '0.17', reference: `${tag} overpayment` })).status()).toBe(409);
    await partial.getByText('Payment history', { exact: true }).click();
    await partial.getByText('Reverse this payment', { exact: true }).click();
    const reversal = partial.getByRole('group', { name: 'Reverse statement payment' });
    await reversal.getByLabel('Reason for change').fill(`${tag} reverse payment`);
    await reversal.getByRole('button', { name: 'Reverse payment' }).click();
    await expect(card.getByText('Recorded payments 0 XLM · Balance due 0.26 XLM')).toBeVisible();
    expect((await post({ ...record, amount: '0.26', reference: `${tag} corrected payment`, reason: `${tag} settle first statement` })).ok()).toBe(true);

    const creditMonth = postingMonth(2);
    await seedStatementCredit(source.id, creditMonth);
    expect(await issueLastMonth(creditMonth)).toMatchObject({ fees: '0', credits: '0.125', carried: '0', netAmount: '-0.125' });
    const carryMonth = postingMonth(1);
    await seedStatementFee(owner.publicKey, carryMonth, '0.25');
    expect(await issueLastMonth(carryMonth)).toMatchObject({ fees: '0.25', credits: '0', carried: '0.125', netAmount: '0.125' });

    await openBuilder(owner.page, 1, { openBlocks: false });
    await openStoreSettings(owner.page, 'Dashboard');
    const merchant = owner.page.getByRole('region', { name: 'Commission statements' });
    await expect(merchant.getByText('Recorded payments 0 XLM · Balance due 0.125 XLM')).toBeVisible();
    await expect(merchant.getByRole('heading', { name: `${firstMonth} · XLM · Paid`, exact: true })).toBeVisible();
    const credit = merchant.getByRole('listitem').filter({ has: owner.page.getByRole('heading', { name: /Credit carried forward/ }) });
    await credit.getByText('Statement lines', { exact: true }).click();
    await expect(credit.getByText(/Refund credit · Order #\d+ · -0.125 XLM/)).toBeVisible();
    await expect(merchant.getByText('Record a received payment')).toHaveCount(0);
    expect(await noHorizontalOverflow(page)).toBe(true);
    expect(await noHorizontalOverflow(owner.page)).toBe(true);
  } finally {
    await context.close();
    await cleanupAdminBilling(admin.publicKey(), owner.publicKey, tag);
  }
});
