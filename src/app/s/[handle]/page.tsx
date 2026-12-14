import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function StorefrontPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> }) {
  const { handle } = await params;
  const { store } = await storefrontStore(handle, '', await searchParams);
  return <PublishedStorefront store={store} />;
}
