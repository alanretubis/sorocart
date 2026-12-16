import type { ListingSearch } from '@/lib/productListing';
import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';
import { storefrontStore } from '@/lib/stores/storefrontPage';

export default async function StorePreviewPageBySlug({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string; slug: string }>;
  searchParams: Promise<ListingSearch>;
}) {
  const { handle, slug } = await params;
  const search = await searchParams;
  const { id, ownerId, store } = await storefrontStore(handle, `preview/${encodeURIComponent(slug)}`, search);
  return <PreviewStorefront store={store} accountId={ownerId} storeId={id} slug={slug} search={search} />;
}
