import { CartPanel } from '@/components/storefront/CartPanel';
import { ShopperPage } from '@/components/storefront/ShopperPage';

export default function CartPage({ params }: { params: { publicKey: string } }) {
  return <ShopperPage publicKey={params.publicKey}><CartPanel publicKey={params.publicKey} /></ShopperPage>;
}
