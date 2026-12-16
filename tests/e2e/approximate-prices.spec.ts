import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { noHorizontalOverflow } from './helpers/layout';
import { addToCartButton, cartLink, publishShop } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

// The app under test reads no real rates (APPROXIMATE_PRICES=off), so the browser gets these.
const useRates = (page: Page) => page.route('**/api/rates', (route) => route.fulfill({ json: { rates: { assets: { XLM: 0.1, USDC: 1 }, currencies: { EUR: 1.25 } } } }));
const language = (page: Page, value: string) => page.addInitScript((tag) => { Object.defineProperty(navigator, 'language', { get: () => tag }); }, value);

test('a shopper sees about what prices are worth on the store page and in the cart', async ({ owner }) => {
  const { page, api } = owner;
  await publishShop(api, [{ name: 'Mug', priceAmount: 25, inventory: 5 }]);
  await useRates(page);
  await language(page, 'en-US');
  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('About $2.50')).toBeVisible();
  expect(formatViolations(await unexpectedViolations(page, 'storefront', KNOWN_EXCEPTIONS))).toEqual([]);
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await cartLink(page, 1).click();
  await page.getByRole('button', { name: 'Increase quantity of Mug' }).click();
  await expect(page.getByText(/^Total: 50(\.0+)? XLM$/)).toBeVisible();
  await expect(page.getByText('About $5.00')).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('a shopper in the euro area sees euros', async ({ owner }) => {
  const { page, api } = owner;
  await publishShop(api, [{ name: 'Mug', priceAmount: 25, inventory: 5 }]);
  await useRates(page);
  await language(page, 'de-DE');
  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('About €2.00')).toBeVisible();
});

test('without rates the store works and shows only the real price', async ({ owner }) => {
  const { page, api } = owner;
  await publishShop(api, [{ name: 'Mug', priceAmount: 25, inventory: 5 }]);
  const answered = page.waitForResponse('**/api/rates');
  await page.goto(await storefrontUrl(api));
  expect(await (await answered).json()).toEqual({ rates: null });
  await expect(page.getByText(/^About /)).toHaveCount(0);
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
});
