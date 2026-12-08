import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { ShopperPage } from '@/components/storefront/ShopperPage';

import { gaianPreviewEnabled } from '@/lib/gaian/preview';

export default function CheckoutPage({ params }: { params: { publicKey: string } }) {
  return <ShopperPage publicKey={params.publicKey}><CheckoutForm publicKey={params.publicKey} gaianQrPreview={gaianPreviewEnabled()} /></ShopperPage>;
}
