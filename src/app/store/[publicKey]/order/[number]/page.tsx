import { OrderConfirmation } from '@/components/storefront/OrderConfirmation';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default async function OrderPage({ params }: { params: Promise<{ publicKey: string; number: string }> }) {
  const { publicKey, number } = await params;
  return <ShopperPage publicKey={publicKey}><OrderConfirmation publicKey={publicKey} number={number} /></ShopperPage>;
}
