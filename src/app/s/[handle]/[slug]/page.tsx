import type { ListingSearch } from '@/lib/productListing';
import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';
import { publicStorefront, publicStorefrontMetadata } from '@/lib/stores/storefrontPage';

type Props = { params: Promise<{ handle: string; slug: string }>; searchParams: Promise<ListingSearch> };

// Rendered per request and never kept: whether the store is available can change at any time.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params, searchParams }: Props) {
  const { handle, slug } = await params;
  return publicStorefrontMetadata(handle, encodeURIComponent(slug), await searchParams);
}

export default async function StorefrontPageBySlug({ params, searchParams }: Props) {
  const { handle, slug } = await params;
  const search = await searchParams;
  const { store, available } = await publicStorefront(handle, encodeURIComponent(slug), search);
  if (!available) return <StoreUnavailable />;
  return <PublishedStorefront store={store} slug={slug} search={search} />;
}
