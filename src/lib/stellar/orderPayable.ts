import { payableAsset } from './payment';
import { paymentsEnabled, usdcIssuer } from './paymentConfig';

// Payable on the network: it has a memo, its asset is one we take, and USDC needs a configured issuer.
// Shared by the owner's and the shopper's order lists so the two never disagree.
export function isOrderPayable(order: { paymentMemo: string | null; assetCode: string }): boolean {
  const asset = payableAsset(order.assetCode);
  return paymentsEnabled() && !!order.paymentMemo && asset !== null && (asset !== 'USDC' || usdcIssuer() !== null);
}
