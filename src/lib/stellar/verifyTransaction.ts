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

// The Freighter shortcut: a shopper reports the hash of the transaction they just sent. The hash is only a
// lookup key; the transaction is read from Horizon and must pass every rule in `paymentSettles` for this
// one order. Returns true only when this call recorded the order paid. Never throws.
export async function settleOrderWithTransaction(orderId: string, storeId: string, txHash: string): Promise<boolean> {
  if (!paymentsEnabled()) return false;
  try {
    const order = await prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: { id: true, paymentStatus: true, paymentMemo: true, total: true, assetCode: true },
    });
    const asset = order ? payableAsset(order.assetCode) : null;
    if (!order || order.paymentStatus !== 'UNPAID' || !order.paymentMemo || !asset) return false;
    // A transaction settles at most one order; skip the Horizon request when it already has.
    if (await prisma.order.findFirst({ where: { paidTxHash: txHash }, select: { id: true } })) return false;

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
    // Conditional on still unpaid, like settle-on-read; the unique index stops a hash settling two orders.
    const result = await prisma.order.updateMany({
      where: { id: order.id, storeId, paymentStatus: 'UNPAID' },
      data: { paymentStatus: 'PAID', paidAt: new Date(match.createdAt), paidTxHash: match.transactionHash, paidAmount: new Prisma.Decimal(match.amount) },
    });
    return result.count === 1;
  } catch {
    return false;
  }
}
