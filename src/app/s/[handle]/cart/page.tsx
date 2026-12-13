import { CartPanel } from '@/components/storefront/CartPanel';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function CartPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> }) {
  const { handle } = await params;
  const { store } = await storefrontStore(handle, 'cart', await searchParams);
  return <ShopperPage store={store}><CartPanel handle={store.handle} /></ShopperPage>;
}
