import { expect, requireBaseUrl, test } from './fixtures';
import { discountUsedCount, orderCount } from './helpers/db';
import { addToCartButton, cartLink, newIdentity, newShopperContext, publishShop, signInShopper } from './helpers/shopper';

const PHONE = '+63 917 123 4567';
const ADDRESS = '12 Mango St, Cebu City';

test('two shoppers race for the last use of a code: one order gets it, the other is told it is used up', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  // Each shopper buys a different product, so the code's row is the only row both checkouts contend on:
  // without its lock both would read the code as unused and both orders would go through.
  await publishShop(api, [{ name: 'Mug', priceAmount: 9, inventory: 5 }, { name: 'Cup', priceAmount: 9, inventory: 5 }]);
  const created = await api.request.post('/api/store/discounts', { data: { code: 'LASTONE', kind: 'PERCENT', percent: 10, maxUses: 1 } });
  expect(created.status()).toBe(201);
  const origin = new URL(requireBaseUrl(baseURL)).origin;
  const contexts = await Promise.all([0, 1].map(() => newShopperContext(browser, baseURL!, testInfo.project.use)));
  try {
    const pages = await Promise.all(contexts.map((c) => c.newPage()));
    for (const [page, product] of [[pages[0], 'Mug'], [pages[1], 'Cup']] as const) {
      await page.goto(`/store/${publicKey}`);
      await addToCartButton(page, product).click();
      await expect(cartLink(page, 1)).toBeVisible();
      await signInShopper(page, newIdentity());
      // Reading the cart merges the guest cart into the account's, so both carts are in place before the race.
      const cart = await (await page.request.get(`/api/shopper/cart?store=${publicKey}`)).json();
      expect(cart.cart.itemCount).toBe(1);
    }
    const body = { store: publicKey, name: 'Racer', email: 'r@example.com', phone: PHONE, address: ADDRESS, discountCode: 'lastone' };
    const results = await Promise.all(pages.map((p) => p.request.post('/api/shopper/checkout', { headers: { Origin: origin }, data: body })));
    const answers = await Promise.all(results.map(async (r) => `${r.status()} ${await r.text()}`));
    expect(results.map((r) => r.status()).sort(), answers.join(' | ')).toEqual([201, 409]);
    const loser = results.find((r) => r.status() === 409)!;
    expect(await loser.json()).toEqual({ error: 'That code has been used up.', discount: 'used-up' });
    expect(await discountUsedCount(publicKey, 'LASTONE')).toBe(1);
    expect(await orderCount(publicKey)).toBe(1);
  } finally { await Promise.all(contexts.map((c) => c.close())); }
});
