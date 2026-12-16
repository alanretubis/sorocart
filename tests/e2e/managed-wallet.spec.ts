import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { emailedCode } from './helpers/admin';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { deleteAccountByEmail, setSessionAge } from './helpers/db';
import { fakeHorizon } from './helpers/fakeHorizon';
import { noHorizontalOverflow } from './helpers/layout';
import { TEST_USDC_ISSUER } from './helpers/test-stellar';

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto('/');
  const choices = page.locator('#sign-in');
  await choices.getByLabel('Email address').fill(email);
  await choices.getByRole('button', { name: 'Email me a code' }).click();
  const code = choices.getByLabel(`Enter the 8-digit code we emailed to ${email}`);
  await expect(code).toBeVisible();
  await code.fill(await emailedCode(page.request, email));
  await choices.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole('banner').locator('button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Account settings' }).click();
  return page.getByRole('dialog', { name: 'Account settings' });
}

const walletOf = async (page: Page): Promise<string> => (await (await page.request.get('/api/auth/session')).json()).account.wallet;
const fund = async (page: Page, address: string, money: { XLM: number; USDC: number }) =>
  expect((await page.request.post('http://localhost:3105/__fund', { data: { address, ...money } })).ok()).toBe(true);

test('an owner without a wallet has one created, withdraws from it, and is warned before deleting the account', async ({ page }) => {
  const email = `managed-${randomUUID()}@example.com`;
  const to = Keypair.random().publicKey();
  try {
    await signUp(page, email);
    let settings = await openSettings(page);
    await settings.getByRole('button', { name: 'Create a wallet for me' }).click();
    await expect(settings.getByRole('list', { name: 'Balance' })).toContainText('10000 XLM');
    const address = await walletOf(page);
    expect(address).toMatch(/^G[A-Z2-7]{55}$/);
    await expect(settings.getByText(address)).toBeVisible();

    await fund(page, address, { XLM: 50, USDC: 20 });
    await fakeHorizon.setAccount(page.request, to, { exists: true });
    await page.reload();
    settings = await openSettings(page);
    await settings.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await settings.getByLabel('What to send').selectOption('USDC');
    await settings.getByLabel('Amount').fill('12.5');
    await settings.getByLabel('Send to (Stellar address)').fill(to);
    expect(formatViolations(await unexpectedViolations(page, 'builder', KNOWN_EXCEPTIONS))).toEqual([]);
    expect(await noHorizontalOverflow(page)).toBe(true);

    // The address cannot hold USDC yet: nothing is sent.
    await settings.getByRole('button', { name: 'Review' }).click();
    await settings.getByRole('button', { name: 'Send now' }).click();
    await expect(settings.getByRole('alert')).toContainText('cannot receive USDC yet');
    await fakeHorizon.setAccount(page.request, to, { exists: true, usdcIssuer: TEST_USDC_ISSUER });

    // Nor with a sign-in from a while ago.
    await setSessionAge(email, 16);
    await settings.getByRole('button', { name: 'Send now' }).click();
    await expect(settings.getByRole('alert')).toContainText('sign in again before you withdraw');
    await setSessionAge(email, 0);

    await settings.getByRole('button', { name: 'Send now' }).click();
    await expect(settings.getByRole('status')).toContainText('Your withdrawal is on its way.');
    const past = settings.getByRole('list', { name: 'Withdrawals' });
    await expect(past.getByRole('listitem')).toHaveCount(1);
    await expect(past).toContainText('12.5 USDC · Sent');
    await expect(settings.getByRole('list', { name: 'Balance' })).toContainText('7.5 USDC');

    await settings.getByRole('button', { name: 'Delete account' }).click();
    await settings.getByLabel('Type DELETE to confirm').fill('DELETE');
    await settings.getByRole('button', { name: 'Delete my account' }).click();
    await expect(settings.getByRole('alert')).toContainText('48 XLM and 7.5 USDC');
    await settings.getByRole('checkbox', { name: /I give up the money/ }).check();
    await settings.getByRole('button', { name: 'Delete my account' }).click();
    await expect(page.locator('#sign-in')).toBeVisible();
  } finally { await deleteAccountByEmail(email); }
});

test('an owner who connected their own wallet is not offered another', async ({ owner }) => {
  const { page } = owner;
  await page.goto('/');
  const settings = await openSettings(page);
  await expect(settings.getByText(owner.publicKey)).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Create a wallet for me' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
  const res = await page.request.post('/api/account/managed-wallet', { headers: { Origin: new URL(page.url()).origin } });
  expect([res.status(), (await res.json()).error]).toEqual([409, 'This account already has a wallet.']);
});
