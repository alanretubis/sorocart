import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import type { StoreComponent } from '../../../src/types/store';
import type { ProductDTO } from '../../../src/types/product';
import { fakeGoogle } from './fakeGoogle';
import { ordered } from './blocks';
import type { ProductInput, StoreApi } from './store';

export const productGrid = (): StoreComponent => ({ id: 'grid', position: 0, type: 'PRODUCT_GRID', props: { heading: 'Shop', showSearch: false } });

/** Adds the products, puts a product grid on Home and publishes. Returns the products in order. */
export async function publishShop(api: StoreApi, products: ProductInput[]): Promise<ProductDTO[]> {
  const made: ProductDTO[] = [];
  for (const p of products) made.push(await api.addProduct(p));
  await api.saveDraft({ components: ordered([productGrid()]) });
  await api.publish();
  return made;
}

export const shopperGroup = (page: Page) => page.getByRole('group', { name: 'Shopper account' });

export interface ShopperIdentity { sub: string; email: string; name: string }
export const newIdentity = (name = 'Sam Shopper'): ShopperIdentity => ({ sub: `sub-${randomUUID()}`, email: `${randomUUID()}@example.com`, name });

/** Signs the shopper in through the fake Google, from whatever page they are on. */
export async function signInShopper(page: Page, identity: ShopperIdentity = newIdentity()): Promise<ShopperIdentity> {
  await fakeGoogle.setIdentity(page.request, identity);
  await shopperGroup(page).getByRole('button', { name: 'Sign in with Google' }).click();
  // In the page it shows Sign out; in a store header, Sign out is behind the account button.
  const group = shopperGroup(page);
  await expect(group.getByRole('button', { name: 'Sign out' }).or(group.getByRole('button', { name: /^Account: / }))).toBeVisible();
  return identity;
}

/** A fresh browser context shaped like the project's device (the owner's page stays untouched). */
export async function newShopperContext(browser: import('@playwright/test').Browser, baseURL: string, use: { viewport?: { width: number; height: number } | null; hasTouch?: boolean; isMobile?: boolean }): Promise<BrowserContext> {
  return browser.newContext({ baseURL, viewport: use.viewport ?? undefined, hasTouch: use.hasTouch, isMobile: use.isMobile });
}

/**
 * Reads the signed-in shopper's cart and asserts it holds `itemCount` items. A guest cart is merged into the shopper's
 * account only on the next cart read (src/lib/shopper/cart.ts), so a test that then checks out by request, or races
 * two checkouts, calls this first: the carts are in place before the requests go out.
 */
export async function expectCartHolds(page: Page, publicKey: string, itemCount: number): Promise<void> {
  const res = await page.request.get(`/api/shopper/cart?store=${publicKey}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).cart.itemCount).toBe(itemCount);
}

export const addToCartButton = (page: Page, name: string) => page.getByRole('button', { name: `Add to cart: ${name}` });
export const cartLink = (page: Page, count: number) => page.getByRole('link', { name: `Cart (${count})` });

export interface PlacedOrder { number: number; page: Page; context: BrowserContext; close: () => Promise<void> }
export interface Contact { name: string; email: string; phone: string; address: string }
/** Contact details to override, an optional delivery pin and an optional discount code. */
export type OrderDetails = Partial<Contact> & { location?: { lat: number; lng: number }; discountCode?: string };
export const DEFAULT_CONTACT: Contact = { name: 'Order Shopper', email: 'order@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City' };

/**
 * Signs a new shopper in (through the fake Google), adds a product and checks out, all by request.
 * The shopper's browser context stays open (so a test can look at their pages) until `close()`.
 */
export async function placeShopperOrderKeepingSession(
  browser: import('@playwright/test').Browser, baseURL: string, use: { viewport?: { width: number; height: number } | null; hasTouch?: boolean; isMobile?: boolean },
  publicKey: string, productId: string, quantity: number, contact: OrderDetails = {},
): Promise<PlacedOrder> {
  const context = await newShopperContext(browser, baseURL, use);
  const page = await context.newPage();
  try {
    await page.goto(`/store/${publicKey}`);
    await signInShopper(page, newIdentity());
    const headers = { Origin: new URL(baseURL).origin };
    const add = await page.request.post('/api/shopper/cart/items', { headers, data: { store: publicKey, productId, quantity } });
    expect(add.status()).toBe(200);
    const placed = await page.request.post('/api/shopper/checkout', { headers, data: { store: publicKey, ...DEFAULT_CONTACT, ...contact } });
    expect(placed.status()).toBe(201);
    const { number } = await placed.json();
    return { number, page, context, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/** The same, for tests that only need the order to exist. */
export async function placeShopperOrder(
  browser: import('@playwright/test').Browser, baseURL: string, use: { viewport?: { width: number; height: number } | null; hasTouch?: boolean; isMobile?: boolean },
  publicKey: string, productId: string, quantity: number, contact: OrderDetails = {},
): Promise<number> {
  const placed = await placeShopperOrderKeepingSession(browser, baseURL, use, publicKey, productId, quantity, contact);
  await placed.close();
  return placed.number;
}
