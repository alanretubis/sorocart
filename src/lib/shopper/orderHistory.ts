import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { formatMoney } from '@/lib/money';
import { isOrderPayable } from '@/lib/stellar/orderPayable';
import { settleStoreOrders } from '@/lib/stellar/settle';
import type { OrderSummary } from './orderStatus';

export { orderLabel } from './orderStatus';
export type { OrderFilter, OrderSummary } from './orderStatus';

export const MAX_SHOPPER_ORDERS = 100;

// The signed-in shopper's orders in one store, newest first. Payments that arrived since the last look are
// recorded first, so a just-paid order does not still say "To pay".
export async function listShopperOrders(accountId: string, storeId: string): Promise<{ orders: OrderSummary[]; truncated: boolean }> {
  try { await settleStoreOrders(storeId); } catch { /* the list is still useful without it */ }
  const rows = await prisma.order.findMany({
    where: { storeId, accountId },
    orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
    take: MAX_SHOPPER_ORDERS + 1,
    select: {
      number: true, createdAt: true, status: true, paymentStatus: true, assetCode: true, total: true, paymentMemo: true, extraTxHashes: true,
      items: { select: { name: true, quantity: true }, orderBy: { id: 'asc' } },
    },
  });
  return {
    truncated: rows.length > MAX_SHOPPER_ORDERS,
    orders: rows.slice(0, MAX_SHOPPER_ORDERS).map((r) => ({
      number: r.number,
      createdAt: r.createdAt.toISOString(),
      status: r.status as OrderSummary['status'],
      paymentStatus: r.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
      payable: isOrderPayable(r),
      assetCode: r.assetCode,
      total: formatMoney(new Prisma.Decimal(r.total)),
      items: r.items.map((i) => ({ name: i.name, quantity: i.quantity })),
      paidTwice: (r.extraTxHashes ?? []).length > 0,
    })),
  };
}
