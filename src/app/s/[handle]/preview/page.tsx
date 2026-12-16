import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function StorePreviewPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> }) {
  const { handle } = await params;
  const { id, ownerId, store } = await storefrontStore(handle, 'preview', await searchParams);
  return <PreviewStorefront store={store} accountId={ownerId} storeId={id} />;
}
