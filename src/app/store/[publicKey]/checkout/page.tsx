import { CheckoutForm } from '@/components/storefront/CheckoutForm';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default function CheckoutPage({ params }: { params: { publicKey: string } }) {
  return <ShopperPage publicKey={params.publicKey}><CheckoutForm publicKey={params.publicKey} /></ShopperPage>;
}
