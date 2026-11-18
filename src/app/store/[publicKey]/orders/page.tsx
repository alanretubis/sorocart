import { OrderHistory } from '@/components/storefront/OrderHistory';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default function OrdersPage({ params }: { params: { publicKey: string } }) {
  return <ShopperPage publicKey={params.publicKey}><OrderHistory publicKey={params.publicKey} /></ShopperPage>;
}
