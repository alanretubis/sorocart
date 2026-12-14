import { expect, test } from './fixtures';
import { addToCartButton, cartLink, newIdentity, newShopperContext, publishShop, shopperGroup, signInShopper } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 5 };
const PEN = { name: 'Pen', priceAmount: 1.2, inventory: 10 };

test('a guest adds products, sees exact totals, changes a quantity and removes a line', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG, PEN]);
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await addToCartButton(page, 'Mug').click();
  await addToCartButton(page, 'Pen').click();
  await expect(cartLink(page, 3)).toBeVisible();
  await cartLink(page, 3).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your cart' })).toBeVisible();
  await expect(page.getByText('Total: 6.20 XLM')).toBeVisible();
  await page.getByRole('button', { name: 'Increase quantity of Mug' }).click();
  await expect(page.getByText('Total: 8.70 XLM')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Pen' }).click();
  await expect(page.getByText('Total: 7.50 XLM')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(page.getByText('Total: 7.50 XLM')).toBeVisible();
});

test('the cart follows the shopper to another device after Google sign-in', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  const who = newIdentity('Dana Device');
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await signInShopper(page, who);
  await expect(cartLink(page, 1)).toBeVisible();

  const other = await newShopperContext(browser, baseURL!, testInfo.project.use);
  try {
    const phone = await other.newPage();
    await phone.goto(await storefrontUrl(api));
    await expect(cartLink(phone, 0)).toBeVisible();
    await signInShopper(phone, who);
    await expect(cartLink(phone, 1)).toBeVisible();
  } finally { await other.close(); }
});

test('Add to cart is hidden for a sold-out product and in the owner preview', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG, { name: 'Gone', priceAmount: 3, inventory: 0 }]);
  await page.goto(await storefrontUrl(api));
  await expect(addToCartButton(page, 'Mug')).toBeVisible();
  await expect(page.getByText('Currently unavailable')).toBeVisible();
  await expect(addToCartButton(page, 'Gone')).toHaveCount(0);
  await page.goto(`${await storefrontUrl(api)}/preview`);
  await expect(page.getByText('Mug', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /to cart/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Cart/ })).toHaveCount(0);
});

test('adding more than the stock is refused with a message', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [{ name: 'Rare', priceAmount: 9, inventory: 2 }]);
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Rare').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await addToCartButton(page, 'Rare').click();
  await expect(cartLink(page, 2)).toBeVisible();
  await addToCartButton(page, 'Rare').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Only 2 left.' })).toBeVisible();
  await expect(cartLink(page, 2)).toBeVisible();
});

test('a price rise and stock drop after adding show in the cart and block checkout until fixed', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  await page.goto(await storefrontUrl(api));
  for (let i = 0; i < 3; i++) await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 3)).toBeVisible();
  expect((await api.patchProduct(mug.id, { priceAmount: 4, inventory: 1 })).ok()).toBe(true);
  await page.goto(`${await storefrontUrl(api)}/cart`);
  await expect(page.getByText('4.00 XLM each')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Only 1 of Mug left.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Proceed to checkout' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Decrease quantity of Mug' }).click();
  await page.getByRole('button', { name: 'Decrease quantity of Mug' }).click();
  await expect(page.getByRole('link', { name: 'Proceed to checkout' })).toBeVisible();
  await expect(page.getByText('Total: 4.00 XLM')).toBeVisible();
});

// A first-time visitor has no cart cookie, so two adds in flight together used to create two guest carts and
// keep only one. The first answer (which carries the new cart cookie) is held back here, so a second request
// sent meanwhile would go without the cookie.
test('two quick adds of different products on a first visit both land in one cart', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG, PEN]);
  let held = false;
  await page.route('**/api/shopper/cart/items', async (route) => {
    if (held || route.request().method() !== 'POST') return route.continue();
    held = true;
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, 800));
    await route.fulfill({ response });
  });
  await page.goto(await storefrontUrl(api));
  await expect(cartLink(page, 0)).toBeVisible();
  await addToCartButton(page, 'Mug').click();
  await addToCartButton(page, 'Pen').click();
  await expect(cartLink(page, 2)).toBeVisible();
  await page.unroute('**/api/shopper/cart/items');
  await page.goto(`${await storefrontUrl(api)}/cart`);
  // The server's cart (read fresh with the cookie the page kept) holds both.
  await expect(cartLink(page, 2)).toBeVisible();
});

test('a product deleted after adding is flagged and blocks checkout', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG, PEN]);
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Mug').click();
  await addToCartButton(page, 'Pen').click();
  await expect(cartLink(page, 2)).toBeVisible();
  const res = await api.request.delete(`/api/store/products/${mug.id}`);
  expect(res.ok()).toBe(true);
  await page.goto(`${await storefrontUrl(api)}/cart`);
  await expect(page.getByText('This product is no longer available.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Proceed to checkout' })).toHaveCount(0);
  await expect(shopperGroup(page)).toBeVisible();
});

test('the Cart button shows a count badge once something is in the cart, and keeps its name', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishShop(api, [MUG]);
  await page.goto(await storefrontUrl(api));
  await expect(cartLink(page, 0)).toBeVisible();
  await expect(page.getByTestId('cart-badge')).toHaveCount(0);
  await addToCartButton(page, 'Mug').click();
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 2)).toBeVisible();
  await expect(page.getByTestId('cart-badge')).toHaveText('2');
  await expect(page.getByTestId('cart-badge')).toBeVisible();
});
