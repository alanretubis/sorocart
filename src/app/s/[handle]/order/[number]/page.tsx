import { OrderConfirmation } from '@/components/storefront/OrderConfirmation';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function OrderPage({ params, searchParams }: { params: Promise<{ handle: string; number: string }>; searchParams: Promise<PageSearch> }) {
  const { handle, number } = await params;
  const { store } = await storefrontStore(handle, `order/${encodeURIComponent(number)}`, await searchParams);
  return <ShopperPage store={store}><OrderConfirmation handle={store.handle} number={number} /></ShopperPage>;
}
