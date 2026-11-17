import { OrderConfirmation } from '@/components/storefront/OrderConfirmation';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default function OrderPage({ params }: { params: { publicKey: string; number: string } }) {
  return <ShopperPage publicKey={params.publicKey}><OrderConfirmation publicKey={params.publicKey} number={params.number} /></ShopperPage>;
}
