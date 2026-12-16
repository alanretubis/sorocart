import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';
import { publicStorefront, publicStorefrontMetadata, type PageSearch } from '@/lib/stores/storefrontPage';

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> };

// Rendered per request and never kept: whether the store is available can change at any time.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params, searchParams }: Props) {
  return publicStorefrontMetadata((await params).handle, '', await searchParams);
}

export default async function StorefrontPage({ params, searchParams }: Props) {
  const { handle } = await params;
  const { store, available } = await publicStorefront(handle, '', await searchParams);
  if (!available) return <StoreUnavailable />;
  return <PublishedStorefront store={store} />;
}
