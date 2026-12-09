import { OrderHistory } from '@/components/storefront/OrderHistory';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default async function OrdersPage({ params }: { params: Promise<{ publicKey: string }> }) {
  const { publicKey } = await params;
  return <ShopperPage publicKey={publicKey}><OrderHistory publicKey={publicKey} /></ShopperPage>;
}
