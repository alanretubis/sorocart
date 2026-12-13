import { expect, test } from './fixtures';
import { orderCount } from './helpers/db';
import { noHorizontalOverflow } from './helpers/layout';
import { addToCartButton, publishShop, signInShopper } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

test.describe.configure({ timeout: 90_000 });

test('local QR preview is opt-in and simulates separate identity and market checks', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [{ name: 'Preview mug', priceAmount: 2.5, inventory: 5 }]);
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Preview mug').click();
  await signInShopper(page);
  await page.goto(`${await storefrontUrl(api)}/checkout`);
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled();
  const preview = page.getByText('Local QR payment preview', { exact: true });
  if (process.env.E2E_GAIAN_QR_PREVIEW !== '1') {
    await expect(preview).toHaveCount(0);
    return;
  }

  await preview.click();
  const market = page.getByLabel('QR payment market');
  await expect(market.locator('option')).toHaveCount(9);
  await expect(market.locator('option')).toContainText(['QR Ph', 'VietQR', 'Pix', 'Transferencias 3.0', 'Yape', 'Plin', 'PromptPay', 'QRIS', 'Bre-B']);
  await page.getByLabel('Delivery address').fill('123 Preview Street');
  await page.getByRole('button', { name: 'Verify identity' }).click();
  const hosted = page.getByRole('dialog', { name: 'Simulated hosted verification' });
  await hosted.getByRole('button', { name: 'Simulate approval' }).click();
  await expect(page.getByText('Your identity verification is under review.')).toBeVisible();
  const checkStatus = page.getByRole('button', { name: 'Check status' });
  await expect(checkStatus).toBeFocused();
  await checkStatus.click();
  await expect(page.getByText('You’re eligible to request a QR quote.', { exact: false })).toBeVisible();
  await market.selectOption({ label: 'Indonesia · QRIS (IDR)' });
  await expect(page.getByText('Payment access for this market is under review.', { exact: false })).toBeVisible();
  await market.selectOption({ label: 'Colombia · Bre-B (COP)' });
  await expect(page.getByText('Payment access for this market is unavailable.', { exact: false })).toBeVisible();
  await market.selectOption({ label: 'Peru · Plin (PEN)' });
  await expect(page.getByText('You’re eligible to request a QR quote.', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Reset preview' }).click();
  await page.getByRole('button', { name: 'Verify identity' }).click();
  await hosted.getByRole('button', { name: 'Simulate rejection' }).click();
  await checkStatus.click();
  await expect(page.getByText('Identity verification was declined.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Delivery address')).toHaveValue('123 Preview Street');
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled();
  expect(await noHorizontalOverflow(page)).toBe(true);
  expect(await orderCount(publicKey)).toBe(0);
});
