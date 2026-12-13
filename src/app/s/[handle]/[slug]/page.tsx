import type { ListingSearch } from '@/lib/productListing';
import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { storefrontStore } from '@/lib/stores/storefrontPage';

export default async function StorefrontPageBySlug({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string; slug: string }>;
  searchParams: Promise<ListingSearch>;
}) {
  const { handle, slug } = await params;
  const search = await searchParams;
  const { store } = await storefrontStore(handle, encodeURIComponent(slug), search);
  return <PublishedStorefront store={store} slug={slug} search={search} />;
}
