import { Keypair } from '@stellar/stellar-sdk';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { fakeHorizon } from './helpers/fakeHorizon';
import { noHorizontalOverflow } from './helpers/layout';
import { TEST_USDC_ISSUER } from './helpers/test-stellar';
import { installWallet } from './helpers/wallet';

// Cashing out: the app checks, signs and submits real transactions; stand-ins play Gaian and the network.
async function openSettings(page: Page) {
  await page.getByRole('banner').locator('button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Account settings' }).click();
  return page.getByRole('dialog', { name: 'Account settings' }).getByRole('group', { name: 'Cash out' });
}

test('an owner turns USDC from their own wallet into a bank payout', async ({ owner, request }) => {
  const { page, api, keypair } = owner;
  await fakeHorizon.setAccount(request, owner.publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER, balance: '3' });
  const wallet = await installWallet(page, keypair);
  await page.goto('/');
  const row = await openSettings(page);
  await row.getByRole('button', { name: 'Cash out to a bank' }).click();
  await row.getByLabel('Amount the bank receives').fill('130000');
  await row.getByLabel('Text of the bank QR code').fill('https://example.com');
  const offer = async () => { await row.getByRole('button', { name: 'See what it costs' }).click(); await expect(row.getByText('5.2000000 USDC')).toBeVisible({ timeout: 15_000 }); };
  await row.getByRole('button', { name: 'See what it costs' }).click();
  await expect(row.getByRole('alert')).toContainText('This is not a bank QR code we can pay.');
  await row.getByRole('button', { name: 'Use a sample code (Vietnam)' }).click();
  await offer();
  await expect(row).toContainText('130,000 VND');
  await expect(row).toContainText('about $0.20');
  await expect(row).toContainText('SAMPLE ACCOUNT · Test Bank, account ending 0018');
  expect(formatViolations(await unexpectedViolations(page, 'builder', KNOWN_EXCEPTIONS))).toEqual([]);
  expect(await noHorizontalOverflow(page)).toBe(true);

  // Another account in the wallet, then too little USDC: nothing is sent either time.
  wallet.switchTo(Keypair.random());
  await row.getByRole('button', { name: 'Pay with wallet' }).click();
  await expect(row.getByRole('alert')).toContainText("to your account's wallet");
  wallet.switchTo(keypair);
  await offer();
  await row.getByRole('button', { name: 'Pay with wallet' }).click();
  await expect(row.getByRole('alert')).toContainText('Your wallet does not have 5.2 USDC. Nothing was sent.');
  const past = row.getByRole('list', { name: 'Cash-outs' });
  await expect(past).toContainText('130,000 VND · Not sent');

  await fakeHorizon.setAccount(request, owner.publicKey, { exists: true, usdcIssuer: TEST_USDC_ISSUER, balance: '50' });
  await offer();
  await row.getByRole('button', { name: 'Pay with wallet' }).click();
  await expect(row.getByRole('status')).toContainText('130,000 VND was paid to Test Bank, account ending 0018.', { timeout: 20_000 });
  await expect(past.getByRole('listitem').first()).toContainText('130,000 VND · Paid to the bank');
  await expect(past.getByRole('link', { name: /View transaction/ })).toHaveCount(1);

  // Sending the same one again pays nothing more.
  const { cashOuts } = await (await api.request.get('/api/account/cash-out')).json();
  const again = await api.request.post('/api/account/cash-out', { data: { action: 'send', id: cashOuts[0].id, transaction: 'x' } });
  expect((await again.json()).cashOut.txHash).toBe(cashOuts[0].txHash);
});
