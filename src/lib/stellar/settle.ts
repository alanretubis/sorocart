import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchRecentPayments } from './horizon';
import { payableAsset, paymentSettles } from './payment';
import { paymentsEnabled, usdcIssuer } from './paymentConfig';
import { recordIncomingPayment } from './paymentClaims';

const THROTTLE_MS = 5_000;
const MAX_ORDERS = 20;
const MARGIN_MS = 5 * 60 * 1000;

// Marks the store's unpaid orders paid when the network shows a matching payment. It is called whenever
// someone looks at an order, and never throws: a slow or failing Horizon just leaves orders unpaid.
export async function settleStoreOrders(storeId: string): Promise<void> {
  if (!paymentsEnabled()) return;
  try {
    // One check per store every few seconds, however many people are looking. The database claim
    // also holds across server instances.
    const now = Date.now();
    const claim = await prisma.store.updateMany({
      where: { id: storeId, OR: [{ lastPaymentCheckAt: null }, { lastPaymentCheckAt: { lt: new Date(now - THROTTLE_MS) } }] },
      data: { lastPaymentCheckAt: new Date(now) },
    });
    if (claim.count !== 1) return;

    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { paymentAddress: true, user: { select: { publicKey: true } } } });
    if (!store) return;
    const destination = store.paymentAddress ?? store.user.publicKey;
    // No saved address and an account without a wallet: the store has nowhere to be paid, so nothing to check.
    if (!destination) return;
    const orders = await prisma.order.findMany({
      where: { storeId, paymentStatus: 'UNPAID', paymentMemo: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: MAX_ORDERS,
      select: { id: true, paymentMemo: true, total: true, assetCode: true, createdAt: true },
    });
    if (orders.length === 0) return;

    const oldest = Math.min(...orders.map((o) => o.createdAt.getTime()));
    const payments = await fetchRecentPayments(destination, { sinceMs: oldest - MARGIN_MS });
    const ctx = { destination, usdcIssuer: usdcIssuer() };
    const used = new Set<string>();
    for (const order of orders) {
      const asset = payableAsset(order.assetCode);
      if (!asset || !order.paymentMemo) continue;
      const match = payments.find((p) => !used.has(p.transactionHash)
        && paymentSettles(p, { paymentMemo: order.paymentMemo as string, total: new Prisma.Decimal(order.total), asset }, ctx));
      if (!match) continue;
      used.add(match.transactionHash);
      try {
        // Conditional on still unpaid, so two checks racing record it once. A hash already recorded
        // on another order violates the unique index and is simply skipped.
        await recordIncomingPayment({ orderId: order.id, storeId, hash: match.transactionHash, at: new Date(match.createdAt), amount: match.amount, allowExtra: false });
      } catch { /* leave it unpaid */ }
    }
  } catch {
    /* Horizon or the database failed; orders stay as they are */
  }
}
