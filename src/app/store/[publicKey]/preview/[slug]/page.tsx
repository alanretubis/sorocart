import type { ListingSearch } from '@/lib/productListing';
import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';

export default async function StorePreviewPageBySlug({
  params,
  searchParams,
}: {
  params: Promise<{ publicKey: string; slug: string }>;
  searchParams: Promise<ListingSearch>;
}) {
  const { publicKey, slug } = await params;
  const search = await searchParams;
  return <PreviewStorefront publicKey={publicKey} slug={slug} search={search} />;
}
