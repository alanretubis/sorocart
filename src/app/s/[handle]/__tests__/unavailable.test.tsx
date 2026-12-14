/** @jest-environment node */
import StorefrontPage, * as home from '@/app/s/[handle]/page';
import StorefrontPageBySlug, * as bySlug from '@/app/s/[handle]/[slug]/page';
import CartPage, * as cart from '@/app/s/[handle]/cart/page';
import CheckoutPage, * as checkout from '@/app/s/[handle]/checkout/page';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';
import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { publicStorefront, publicStorefrontMetadata } from '@/lib/stores/storefrontPage';

jest.mock('@/lib/stores/storefrontPage', () => ({ publicStorefront: jest.fn(), publicStorefrontMetadata: jest.fn() }));
jest.mock('@/components/storefront/PublishedStorefront', () => ({ PublishedStorefront: () => null }));
jest.mock('@/components/storefront/ShopperPage', () => ({ ShopperPage: () => null }));
jest.mock('@/components/storefront/CartPanel', () => ({ CartPanel: () => null }));
jest.mock('@/components/storefront/CheckoutForm', () => ({ CheckoutForm: () => null }));

const store = { handle: 'cedar', ownerWallet: 'GOWNER' };
// Every page's params carry the handle; the page slug is there for the slug page.
const props = (params: object) => ({ params: Promise.resolve({ handle: 'cedar', slug: 'about', ...params }), searchParams: Promise.resolve({}) });

const pages = [
  ['home', home, () => StorefrontPage(props({})), ''],
  ['page', bySlug, () => StorefrontPageBySlug(props({})), 'about'],
  ['cart', cart, () => CartPage(props({})), 'cart'],
  ['checkout', checkout, () => CheckoutPage(props({})), 'checkout'],
] as const;

test.each(pages)('the %s page is rendered per request, never kept', (_name, mod) => {
  expect(mod.dynamic).toBe('force-dynamic');
});

test.each(pages)('the %s page of an unavailable store is the unavailable page', async (_name, mod, render, rest) => {
  jest.mocked(publicStorefront).mockResolvedValue({ id: 's1', store, available: false });
  expect((await render()).type).toBe(StoreUnavailable);
  expect(publicStorefront).toHaveBeenCalledWith('cedar', rest, {});
  jest.mocked(publicStorefrontMetadata).mockResolvedValue({ robots: { index: false } });
  await expect(mod.generateMetadata(props({}))).resolves.toEqual({ robots: { index: false } });
  expect(publicStorefrontMetadata).toHaveBeenCalledWith('cedar', rest, {});
});

test('an available store renders its storefront', async () => {
  jest.mocked(publicStorefront).mockResolvedValue({ id: 's1', store, available: true });
  expect((await StorefrontPage(props({}))).type).toBe(PublishedStorefront);
});
