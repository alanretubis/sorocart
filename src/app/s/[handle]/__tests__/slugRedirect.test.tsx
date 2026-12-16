/** @jest-environment node */
import StorefrontPageBySlug from '@/app/s/[handle]/[slug]/page';
import StorePreviewPageBySlug from '@/app/s/[handle]/preview/[slug]/page';
import OrderPage from '@/app/s/[handle]/order/[number]/page';
import { publicStorefront, storefrontStore } from '@/lib/stores/storefrontPage';

jest.mock('@/lib/stores/storefrontPage', () => ({
  storefrontStore: jest.fn(async () => { throw new Error('STOP'); }),
  publicStorefront: jest.fn(async () => { throw new Error('STOP'); }),
}));
jest.mock('@/components/storefront/PublishedStorefront', () => ({ PublishedStorefront: () => null }));
jest.mock('@/components/storefront/PreviewStorefront', () => ({ PreviewStorefront: () => null }));
jest.mock('@/components/storefront/OrderConfirmation', () => ({ OrderConfirmation: () => null }));
jest.mock('@/components/storefront/ShopperPage', () => ({ ShopperPage: () => null }));

const props = <T extends object>(params: T) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });

// The sub-path a rename redirect keeps is built from the decoded route value, so each one is encoded again.
test.each([
  ['page', () => StorefrontPageBySlug(props({ handle: 'cedar', slug: 'a b/c?' })), 'a%20b%2Fc%3F', publicStorefront],
  ['preview page', () => StorePreviewPageBySlug(props({ handle: 'cedar', slug: 'a b/c?' })), 'preview/a%20b%2Fc%3F', storefrontStore],
  ['order page', () => OrderPage(props({ handle: 'cedar', number: '1/2' })), 'order/1%2F2', storefrontStore],
])('the %s encodes its segment in the redirect sub-path', async (_name, render, rest, resolver) => {
  await expect(render()).rejects.toThrow('STOP');
  expect(resolver).toHaveBeenCalledWith('cedar', rest, {});
});
