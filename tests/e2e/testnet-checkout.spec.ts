import { Keypair } from '@stellar/stellar-sdk';
import { expect, test } from './fixtures';
import { addUsdcTrustline, buyTestnetUsdc, fundTestnetWallet, fundUsdcWallet } from './helpers/live-testnet';
import { placeShopperOrderKeepingSession, publishShop } from './helpers/shopper';
import { installWallet } from './helpers/wallet';
import { storefrontUrl, storeHandle } from './helpers/store';

test('Circle USDC settles a shopper order after the merchant adds a Testnet trustline', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(240_000);
  const shopper = Keypair.random();
  await fundUsdcWallet(shopper);
  await buyTestnetUsdc(shopper);
  await fundTestnetWallet(owner.keypair);

  const [item] = await publishShop(owner.api, [
    { name: 'Testnet demo mug', priceAmount: 1.25, priceAssetCode: 'USDC', inventory: 1 },
  ]);
  const order = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(owner.api), item.id, 1);
  try {
    await installWallet(order.page, shopper);
    await order.page.goto(`${await storefrontUrl(owner.api)}/order/${order.number}`);
    const blockedPayment = order.page.getByRole('region', { name: 'Payment', exact: true });
    const payment = order.page.getByRole('region', { name: /^(Pay with Stellar|Payment and refunds)$/ });
    await expect(blockedPayment.getByRole('status')).toContainText('needs a trustline for this Testnet USDC', { timeout: 30_000 });
    await expect(order.page.getByRole('button', { name: 'Pay with Varial' })).toHaveCount(0);
    await addUsdcTrustline(owner.keypair);
    await blockedPayment.getByRole('button', { name: 'Check receiving wallet' }).click();
    const pay = payment.getByRole('button', { name: 'Pay with Varial' });
    await expect(pay).toBeEnabled({ timeout: 30_000 });
    await pay.click();
    await expect(payment.getByText('Payment received. Thank you!')).toBeVisible({ timeout: 45_000 });

    const response = await order.page.request.get(`/api/shopper/orders/${order.number}/payment?store=${owner.publicKey}`);
    expect(response.ok()).toBeTruthy();
    const { payment: settled } = await response.json();
    expect(settled.paymentStatus).toBe('PAID');
    expect(settled.txHash).toMatch(/^[a-f0-9]{64}$/);
    console.log(`Stellar Testnet USDC payment hash: ${settled.txHash}`);
    await expect(payment.getByRole('link', { name: 'View transaction' }))
      .toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${settled.txHash}`);
    await testInfo.attach('Shopper payment', { body: await order.page.screenshot(), contentType: 'image/png' });

    await owner.page.goto('/orders');
    const orderCard = owner.page.getByRole('article', { name: `Order #${order.number}` });
    await expect(orderCard.getByText('Paid', { exact: true })).toBeVisible();
    await testInfo.attach('Owner order', { body: await owner.page.screenshot(), contentType: 'image/png' });
  } finally {
    await order.close();
  }
});
