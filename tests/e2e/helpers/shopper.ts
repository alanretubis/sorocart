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
  await expect(shopperGroup(page).getByRole('button', { name: 'Sign out' })).toBeVisible();
  return identity;
}

/** A fresh browser context shaped like the project's device (the owner's page stays untouched). */
export async function newShopperContext(browser: import('@playwright/test').Browser, baseURL: string, use: { viewport?: { width: number; height: number } | null; hasTouch?: boolean; isMobile?: boolean }): Promise<BrowserContext> {
  return browser.newContext({ baseURL, viewport: use.viewport ?? undefined, hasTouch: use.hasTouch, isMobile: use.isMobile });
}

export const addToCartButton = (page: Page, name: string) => page.getByRole('button', { name: `Add to cart: ${name}` });
export const cartLink = (page: Page, count: number) => page.getByRole('link', { name: `Cart (${count})` });
