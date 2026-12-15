import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { ShopperPage } from '@/components/storefront/ShopperPage';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';
import { gaianPreviewEnabled } from '@/lib/gaian/preview';
import { publicStorefront, publicStorefrontMetadata, type PageSearch } from '@/lib/stores/storefrontPage';

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<PageSearch> };

// Rendered per request and never kept: whether the store is available can change at any time.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params, searchParams }: Props) {
  return publicStorefrontMetadata((await params).handle, 'checkout', await searchParams);
}

export default async function CheckoutPage({ params, searchParams }: Props) {
  const { handle } = await params;
  const { store, available } = await publicStorefront(handle, 'checkout', await searchParams);
  if (!available) return <StoreUnavailable />;
  return <ShopperPage store={store}><CheckoutForm handle={store.handle} gaianQrPreview={gaianPreviewEnabled()} /></ShopperPage>;
}
