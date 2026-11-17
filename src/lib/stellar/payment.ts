import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { NETWORK_PASSPHRASE } from './paymentConfig';

const MEMO_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O/1/I/L, easy to read aloud and retype
export type PayableAsset = 'XLM' | 'USDC';

// "SC-" plus 10 characters: 32^10 is about 50 bits, and the whole memo fits Stellar's 28-byte text memo.
export function newPaymentMemo(): string {
  let id = '';
  for (let i = 0; i < 10; i++) id += MEMO_ALPHABET[randomInt(MEMO_ALPHABET.length)];
  return `SC-${id}`;
}

// Only these two asset codes can be paid on the network; anything else is arranged with the store.
export function payableAsset(assetCode: string): PayableAsset | null {
  const code = assetCode.trim().toUpperCase();
  return code === 'XLM' || code === 'USDC' ? code : null;
}

export function buildPaymentUri(p: { destination: string; amount: string; memo: string; asset: PayableAsset; usdcIssuer: string | null }): string {
  const params = new URLSearchParams({ destination: p.destination, amount: p.amount, memo: p.memo, memo_type: 'MEMO_TEXT', network_passphrase: NETWORK_PASSPHRASE });
  if (p.asset === 'USDC') {
    if (!p.usdcIssuer) throw new Error('USDC needs a configured issuer');
    params.set('asset_code', 'USDC');
    params.set('asset_issuer', p.usdcIssuer);
  }
  return `web+stellar:pay?${params.toString()}`;
}

// One payment operation from Horizon, joined with its transaction.
export interface HorizonPayment {
  transactionHash: string;
  transactionSuccessful: boolean;
  createdAt: string;
  type: 'payment' | 'path_payment_strict_receive' | 'path_payment_strict_send';
  to: string;
  asset: { native: true } | { native: false; code: string; issuer: string };
  // The amount that arrived at `to` (for path payments, what was delivered, not what was sent).
  amount: string;
  memoType: string | null;
  memo: string | null;
}

// Every rule in one place. A payment settles an order only if all hold.
export function paymentSettles(
  payment: HorizonPayment,
  order: { paymentMemo: string; total: Prisma.Decimal; asset: PayableAsset },
  ctx: { destination: string; usdcIssuer: string | null },
): boolean {
  if (!order.paymentMemo) return false;
  if (!payment.transactionSuccessful) return false;
  if (payment.memoType !== 'text' || payment.memo !== order.paymentMemo) return false;
  if (payment.to !== ctx.destination) return false;
  if (order.asset === 'XLM') {
    if (!payment.asset.native) return false;
  } else {
    if (!ctx.usdcIssuer || payment.asset.native) return false;
    if (payment.asset.code !== 'USDC' || payment.asset.issuer !== ctx.usdcIssuer) return false;
  }
  let received: Prisma.Decimal;
  try { received = new Prisma.Decimal(payment.amount); } catch { return false; }
  return received.greaterThanOrEqualTo(order.total);
}
