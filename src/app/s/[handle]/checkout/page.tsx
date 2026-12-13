import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { gaianPreviewEnabled } from '@/lib/gaian/preview';
import { storefrontStore, type PageSearch } from '@/lib/stores/storefrontPage';

export default async function CheckoutPage({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> }) {
  const { handle } = await params;
  const { store } = await storefrontStore(handle, 'checkout', await searchParams);
  return <ShopperPage store={store}><CheckoutForm handle={store.handle} gaianQrPreview={gaianPreviewEnabled()} /></ShopperPage>;
}
