import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';
import { DEFAULT_CONTACT, newIdentity, publishShop, shopperGroup, signInShopper, type ShopperIdentity } from './helpers/shopper';
import type { StoreApi } from './helpers/store';
import { storefrontUrl } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 5 };
type Owner = { page: Page; api: StoreApi; publicKey: string };

async function expectAccessible(page: Page, label: string) {
  await page.mouse.move(0, 0);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(formatViolations(results.violations), `${label} axe`).toEqual([]);
  expect(await noHorizontalOverflow(page)).toBe(true);
}

// A signed-in shopper with one mug in the cart.
async function withCart({ page, api, publicKey }: Owner): Promise<ShopperIdentity> {
  const [mug] = await publishShop(api, [MUG]);
  await page.goto(await storefrontUrl(api));
  const identity = await signInShopper(page, newIdentity());
  const headers = { Origin: new URL(page.url()).origin };
  expect((await page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId: mug.id, quantity: 1 } })).status()).toBe(200);
  return identity;
}

async function withOrder(owner: Owner): Promise<{ identity: ShopperIdentity; number: number }> {
  const identity = await withCart(owner);
  const headers = { Origin: new URL(owner.page.url()).origin };
  const placed = await owner.page.request.post('/api/shopper/checkout', { headers, data: { store: owner.publicKey, ...DEFAULT_CONTACT } });
  expect(placed.status()).toBe(201);
  return { identity, number: (await placed.json()).number };
}

// The page's own sign-in button, not the header's.
const pageSignIn = (page: Page) => page.locator('section').getByRole('button', { name: 'Sign in with Google' });

test('zoom is never capped', async ({ page }) => {
  await page.goto('/');
  const content = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(content).toContain('width=device-width');
  expect(content).not.toMatch(/maximum-scale|user-scalable/);
});

for (const [route, total] of [['cart', 'Total: 2.50 XLM'], ['checkout', 'Total: 2.50 XLM']] as const) {
  test(`${route}: a cart that fails to load says so, and Try again loads it`, async ({ owner }) => {
    const { page, publicKey } = owner;
    await withCart(owner);
    await page.route('**/api/shopper/cart?*', (r) => r.fulfill({ status: 500, json: { error: 'x' } }));
    await page.goto(`${await storefrontUrl(owner.api)}/${route}`);
    const alert = page.getByRole('alert').filter({ hasText: "Couldn't load your cart." });
    await expect(alert).toBeVisible();
    await reviewShot(page, `recovery ${route} failed`);
    await expectAccessible(page, `${route} failed`);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(alert).toBeVisible();
    await page.unroute('**/api/shopper/cart?*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(total)).toBeVisible();
  });
}

test('checkout: a failed cart refresh preserves the form and requires a retry before placing the order', async ({ owner }) => {
  const { page, publicKey } = owner;
  await withCart(owner);
  await page.goto(`${await storefrontUrl(owner.api)}/checkout`);
  await page.getByLabel('Phone').fill(DEFAULT_CONTACT.phone);
  await page.getByLabel('Delivery address').fill(DEFAULT_CONTACT.address);
  await expect(page.getByText('Total: 2.50 XLM')).toBeVisible();
  const cart = '**/api/shopper/cart?*';
  const checkout = '**/api/shopper/checkout';
  await page.route(cart, (r) => r.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } }));
  await page.route(checkout, (r) => r.fulfill({ status: 409, json: { error: 'Your cart changed.' } }));
  const placeOrder = page.getByRole('button', { name: 'Place order' });
  await placeOrder.click();
  const warning = page.getByRole('alert').filter({ hasText: 'The items and total shown may be out of date.' });
  await expect(warning).toBeVisible();
  await expect(page.getByText('Total: 2.50 XLM')).toBeVisible();
  await expect(placeOrder).toBeDisabled();

  await page.unroute(cart);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByLabel('Delivery address')).toHaveValue(DEFAULT_CONTACT.address);
  await expect(placeOrder).toBeEnabled();
});

test('checkout: a session that ends before Place order offers sign-in there, and the cart is still saved', async ({ owner }) => {
  const { page, publicKey } = owner;
  const identity = await withCart(owner);
  await page.goto(`${await storefrontUrl(owner.api)}/checkout`);
  await page.getByLabel('Phone').fill(DEFAULT_CONTACT.phone);
  await page.getByLabel('Delivery address').fill(DEFAULT_CONTACT.address);
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Your session ended, so no order was placed.' })).toBeVisible();
  await expect(pageSignIn(page)).toBeVisible();
  // The header shares the session, so it no longer shows the shopper as signed in.
  await expect(shopperGroup(page).getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await reviewShot(page, 'recovery checkout session ended');
  await expectAccessible(page, 'checkout session ended');
  await signInShopper(page, identity);
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(owner.api)}/checkout$`));
  await expect(page.getByText('Total: 2.50 XLM')).toBeVisible();
});

test('order page: a session that ends while waiting for a payment offers sign-in, then shows the order again', async ({ owner }) => {
  const { page, publicKey } = owner;
  const { identity, number } = await withOrder(owner);
  await page.goto(`${await storefrontUrl(owner.api)}/order/${number}`);
  await expect(page.getByText('Watching for your payment…')).toBeVisible();
  await page.context().clearCookies();
  await expect(page.getByRole('alert').filter({ hasText: "If you already sent a payment, don't send it again." })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("We couldn't find that order.")).toHaveCount(0);
  await reviewShot(page, 'recovery order session ended');
  await expectAccessible(page, 'order session ended');
  await signInShopper(page, identity);
  await expect(page.getByRole('heading', { level: 1, name: `Order #${number} placed` })).toBeVisible();
});

test('order page: a failed load is not a missing order, a missing order still is, and signing out in the header hides the order', async ({ owner }) => {
  const { page, publicKey } = owner;
  const { number } = await withOrder(owner);
  const read = `**/api/shopper/orders/${number}?*`;
  await page.route(read, (r) => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.goto(`${await storefrontUrl(owner.api)}/order/${number}`);
  await expect(page.getByRole('alert').filter({ hasText: "Couldn't load your order." })).toBeVisible();
  await reviewShot(page, 'recovery order failed');
  await expectAccessible(page, 'order failed');
  await page.unroute(read);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Order #${number} placed` })).toBeVisible();

  await page.goto(`${await storefrontUrl(owner.api)}/order/${number + 1}`);
  await expect(page.getByText("We couldn't find that order.")).toBeVisible();

  await page.goto(`${await storefrontUrl(owner.api)}/order/${number}`);
  await expect(page.getByText(DEFAULT_CONTACT.address)).toBeVisible();
  const signOut = shopperGroup(page).getByRole('button', { name: 'Sign out' });
  if (!(await signOut.isVisible())) await shopperGroup(page).getByRole('button', { name: /^Account: / }).click();
  await signOut.click();
  await expect(page.getByText('Sign in to see your order.')).toBeVisible();
  await expect(page.getByText(DEFAULT_CONTACT.address)).toHaveCount(0);
});
