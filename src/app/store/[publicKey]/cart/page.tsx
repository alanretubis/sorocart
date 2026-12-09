import { CartPanel } from '@/components/storefront/CartPanel';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default async function CartPage({ params }: { params: Promise<{ publicKey: string }> }) {
  const { publicKey } = await params;
  return <ShopperPage publicKey={publicKey}><CartPanel publicKey={publicKey} /></ShopperPage>;
}
