import { OrderHistory } from '@/components/storefront/OrderHistory';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> }) {
  const { handle } = await params;
  const { store } = await storefrontStore(handle, 'orders', await searchParams);
  return <ShopperPage store={store}><OrderHistory handle={store.handle} /></ShopperPage>;
}
