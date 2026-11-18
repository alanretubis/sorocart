import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchTransactionPayments } from './horizon';
import { payableAsset, paymentSettles } from './payment';
import { paymentsEnabled, usdcIssuer } from './paymentConfig';

const THROTTLE_MS = 5_000;
// When each order was last checked on Horizon. In memory, so per server instance: it bounds what one
// shopper can make this server ask Horizon for, but it is not the shared rate limiter (still outstanding).
const lastCheck = new Map<string, number>();
function claimCheck(orderId: string): boolean {
  const now = Date.now();
  const last = lastCheck.get(orderId);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  if (lastCheck.size > 1000) lastCheck.forEach((t, id) => { if (now - t >= THROTTLE_MS) lastCheck.delete(id); });
  lastCheck.set(orderId, now);
  return true;
}

export const MAX_EXTRA_PAYMENTS = 10;

// The Freighter shortcut: a shopper reports the hash of the transaction they just sent. The hash is only a
// lookup key; the transaction is read from Horizon and must pass every rule in `paymentSettles` for this
// one order. For an unpaid order a match settles it ('settled'). For an order already paid with another
// transaction, a match is a second payment: it is recorded in `extraTxHashes` ('extra') so the shopper is
// warned and the store can refund it; the original payment is never changed. Never throws.
export async function settleOrderWithTransaction(orderId: string, storeId: string, txHash: string): Promise<'settled' | 'extra' | false> {
  if (!paymentsEnabled()) return false;
  try {
    const order = await prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: { id: true, paymentStatus: true, paymentMemo: true, total: true, assetCode: true, paidTxHash: true, extraTxHashes: true },
    });
    const asset = order ? payableAsset(order.assetCode) : null;
    if (!order || !order.paymentMemo || !asset) return false;
    const extra = order.paymentStatus === 'PAID';
    if (extra && (txHash === order.paidTxHash || (order.extraTxHashes ?? []).length >= MAX_EXTRA_PAYMENTS)) return false;
    if (!extra && order.paymentStatus !== 'UNPAID') return false;
    // A transaction counts for at most one order, once; skip the Horizon request when it already has.
    if (await prisma.order.findFirst({ where: { OR: [{ paidTxHash: txHash }, { extraTxHashes: { has: txHash } }] }, select: { id: true } })) return false;

    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { paymentAddress: true, user: { select: { publicKey: true } } } });
    if (!store) return false;
    // A throttled call changes nothing; the panel's polling still settles the order.
    if (!claimCheck(order.id)) return false;
    const payments = await fetchTransactionPayments(txHash);
    if (!payments) return false;
    const ctx = { destination: store.paymentAddress ?? store.user.publicKey, usdcIssuer: usdcIssuer() };
    const total = new Prisma.Decimal(order.total);
    const match = payments.find((p) => p.transactionHash === txHash && paymentSettles(p, { paymentMemo: order.paymentMemo as string, total, asset }, ctx));
    if (!match) return false;
    const recordExtra = async () => {
      const result = await prisma.order.updateMany({
        where: { id: order.id, storeId, paymentStatus: 'PAID', NOT: { extraTxHashes: { has: txHash } } },
        data: { extraTxHashes: { push: txHash } },
      });
      return result.count === 1 ? 'extra' as const : false;
    };
    if (extra) return await recordExtra();
    // Conditional on still unpaid, like settle-on-read; the unique index stops a hash settling two orders.
    const result = await prisma.order.updateMany({
      where: { id: order.id, storeId, paymentStatus: 'UNPAID' },
      data: { paymentStatus: 'PAID', paidAt: new Date(match.createdAt), paidTxHash: match.transactionHash, paidAmount: new Prisma.Decimal(match.amount) },
    });
    if (result.count === 1) return 'settled';
    // Another check settled the order meanwhile. If it did so with a different transaction, this one is a
    // second payment of it and is recorded as such, so the shopper is warned and the store can refund.
    const now = await prisma.order.findFirst({ where: { id: order.id, storeId }, select: { paymentStatus: true, paidTxHash: true } });
    if (now?.paymentStatus === 'PAID' && now.paidTxHash !== txHash) return await recordExtra();
    return false;
  } catch {
    return false;
  }
}
