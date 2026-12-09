import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { ShopperPage } from '@/components/storefront/ShopperPage';

import { gaianPreviewEnabled } from '@/lib/gaian/preview';

export default async function CheckoutPage({ params }: { params: Promise<{ publicKey: string }> }) {
  const { publicKey } = await params;
  return <ShopperPage publicKey={publicKey}><CheckoutForm publicKey={publicKey} gaianQrPreview={gaianPreviewEnabled()} /></ShopperPage>;
}
