import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { formatMoney } from '@/lib/money';
import { isOrderPayable } from '@/lib/stellar/orderPayable';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { refreshHeldPayments } from '@/lib/escrow/held';
import { HELD_SELECT, heldView } from '@/lib/escrow/view';
import { later } from '@/lib/later';
import { closeLapsedIssues } from '@/lib/issues/store';
import { historyBadge } from '@/lib/issues/rules';
import type { OrderSummary } from './orderStatus';
import { refundSummary } from '@/lib/refunds/summary';
import { outstandingDuplicates } from '@/lib/refunds/types';

export { orderLabel } from './orderStatus';
export type { OrderFilter, OrderSummary } from './orderStatus';

export const MAX_SHOPPER_ORDERS = 100;

// The signed-in shopper's orders in one store, newest first. Payments that arrived since the last look are
// recorded first, so a just-paid order does not still say "To pay".
export async function listShopperOrders(accountId: string, storeId: string, now: Date = new Date()): Promise<{ orders: OrderSummary[]; truncated: boolean }> {
  try { await settleStoreOrders(storeId); } catch { /* the list is still useful without it */ }
  later(() => refreshHeldPayments({ storeId, accountId }, now));
  // A proposal nobody answered for 7 days is saved as closed by this look.
  try { await closeLapsedIssues({ storeId, accountId }, now); } catch { /* likewise */ }
  const rows = await prisma.order.findMany({
    where: { storeId, accountId },
    orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
    take: MAX_SHOPPER_ORDERS + 1,
    select: {
      number: true, createdAt: true, status: true, paymentStatus: true, assetCode: true, total: true, paymentMemo: true, extraTxHashes: true, paidTxHash: true, paidAmount: true, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] },
      heldPayment: { select: HELD_SELECT },
      items: { select: { name: true, quantity: true }, orderBy: { id: 'asc' } },
      issues: { orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 1, select: { status: true, shopperUnread: true } },
    },
  });
  return {
    truncated: rows.length > MAX_SHOPPER_ORDERS,
    orders: rows.slice(0, MAX_SHOPPER_ORDERS).map((r) => ({
      number: r.number,
      createdAt: r.createdAt.toISOString(),
      status: r.status as OrderSummary['status'],
      paymentStatus: r.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
      payable: r.heldPayment ? true : isOrderPayable(r),
      held: heldView(r.heldPayment)?.state ?? null,
      assetCode: r.assetCode,
      total: formatMoney(new Prisma.Decimal(r.total)),
      items: r.items.map((i) => ({ name: i.name, quantity: i.quantity })),
      paidTwice: outstandingDuplicates(r.extraTxHashes ?? [], refundSummary(r)).length > 0,
      refunds: refundSummary(r),
      issueBadge: historyBadge(r.issues[0] ?? null),
    })),
  };
}
