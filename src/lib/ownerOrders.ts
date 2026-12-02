import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { orderDiscountView } from '@/lib/discounts/orderDiscount';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { isOrderPayable } from '@/lib/stellar/orderPayable';
import { closeLapsedIssues, ownerIssueCounts } from '@/lib/issues/store';
import type { IssueCloseReasonName, IssueReasonName, IssueStatusName } from '@/lib/issues/rules';
import { type GeoPoint, storedLocation } from '@/lib/shopper/location';
import { refundSummary } from '@/lib/refunds/summary';
import type { RefundSummary } from '@/lib/refunds/types';
import type { OrderRefund } from '@prisma/client';

export const MAX_OWNER_ORDERS = 200;
const MAX_ORDER_NUMBER = 2_147_483_647;

export type OrderStatusName = 'PENDING' | 'FULFILLED' | 'CANCELLED';

export interface OwnerOrderView {
  number: number;
  status: OrderStatusName;
  createdAt: string;
  assetCode: string;
  total: string;
  // The price before any discount (the total for a full-price order), and the code and amount taken off.
  subtotal: string;
  discount: { code: string; amount: string } | null;
  name: string;
  email: string;
  phone: string;
  address: string;
  location: GeoPoint | null;
  // Payment on the Stellar network: whether this order can be paid there, and how it was settled.
  payable: boolean;
  paymentStatus: 'UNPAID' | 'PAID';
  paidAt: string | null;
  paidTxHash: string | null;
  // Payments after the first: the shopper paid more than once and is owed a refund.
  extraTxHashes: string[];
  refunds?: RefundSummary;
  items: { name: string; quantity: number; unitPrice: string; lineTotal: string }[];
  // The order's newest issue; `unread` is the owner's unread flag on it.
  issue: { status: IssueStatusName; closeReason: IssueCloseReasonName | null; reason: IssueReasonName; unread: boolean } | null;
}

interface OrderRow {
  number: number; status: string; createdAt: Date; assetCode: string; total: Prisma.Decimal | string;
  subtotal?: Prisma.Decimal | string | null; discountCode?: string | null; discountAmount?: Prisma.Decimal | string | null;
  name: string; email: string; phone: string; address: string;
  deliveryLat?: Prisma.Decimal | string | null; deliveryLng?: Prisma.Decimal | string | null;
  paymentMemo: string | null; paymentStatus: string; paidAt: Date | null; paidTxHash: string | null; extraTxHashes?: string[];
  items: { name: string; quantity: number; unitPrice: Prisma.Decimal | string }[];
  issues?: { status: IssueStatusName; closeReason: IssueCloseReasonName | null; reason: IssueReasonName; ownerUnread: boolean }[];
  paidAmount?: Prisma.Decimal | string | null;
  refunds?: OrderRefund[];
}

const NON_CLOSED = ['OPEN', 'PROPOSED'] as const;
// An order's newest issue: the latest openedAt, ties by id.
const NEWEST_ISSUE = {
  orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 1, select: { status: true, closeReason: true, reason: true, ownerUnread: true },
} satisfies Prisma.Order$issuesArgs;

const money = (v: Prisma.Decimal | string) => formatMoney(new Prisma.Decimal(v));

function toView(order: OrderRow): OwnerOrderView {
  return {
    number: order.number,
    status: order.status as OrderStatusName,
    createdAt: order.createdAt.toISOString(),
    assetCode: order.assetCode,
    total: money(order.total),
    ...orderDiscountView({ total: order.total, subtotal: order.subtotal ?? null, discountCode: order.discountCode ?? null, discountAmount: order.discountAmount ?? null }),
    name: order.name, email: order.email, phone: order.phone, address: order.address,
    location: storedLocation(order.deliveryLat, order.deliveryLng),
    payable: isOrderPayable(order),
    paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    paidTxHash: order.paidTxHash,
    extraTxHashes: order.extraTxHashes ?? [],
    refunds: refundSummary(order),
    items: order.items.map((i) => ({
      name: i.name, quantity: i.quantity, unitPrice: money(i.unitPrice), lineTotal: money(new Prisma.Decimal(i.unitPrice).times(i.quantity)),
    })),
    issue: order.issues?.[0]
      ? { status: order.issues[0].status, closeReason: order.issues[0].closeReason, reason: order.issues[0].reason, unread: order.issues[0].ownerUnread }
      : null,
  };
}

// Newest first: the newest 200 orders plus any older order with an issue that is not closed (an owner must not lose sight
// of one). `pendingCount` covers every pending order, `issueCount` every order with a non-closed issue, not just the
// ones returned. `truncated` means more than 200 orders exist.
export async function listOwnerOrders(
  publicKey: string, now: Date = new Date(),
): Promise<{ orders: OwnerOrderView[]; pendingCount: number; truncated: boolean; issueCount: number; unreadIssueCount: number }> {
  const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });
  if (!store) return { orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0 };
  // Payments that arrived since the last look are recorded first, so the list is current.
  try { await settleStoreOrders(store.id); } catch { /* the list is still useful without it */ }
  // A proposal nobody answered for 7 days is saved as closed by this look.
  try { await closeLapsedIssues({ storeId: store.id }, now); } catch { /* likewise */ }
  const include = { items: { orderBy: { id: 'asc' } }, issues: NEWEST_ISSUE, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] } } satisfies Prisma.OrderInclude;
  const [rows, pendingCount, issueCount, counts] = await Promise.all([
    prisma.order.findMany({ where: { storeId: store.id }, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }], take: MAX_OWNER_ORDERS + 1, include }),
    prisma.order.count({ where: { storeId: store.id, status: 'PENDING' } }),
    prisma.order.count({ where: { storeId: store.id, issues: { some: { status: { in: [...NON_CLOSED] } } } } }),
    ownerIssueCounts(publicKey, now),
  ]);
  const truncated = rows.length > MAX_OWNER_ORDERS;
  const newest = rows.slice(0, MAX_OWNER_ORDERS);
  let orders = newest;
  if (truncated) {
    const older = await prisma.order.findMany({
      where: { storeId: store.id, id: { notIn: newest.map((o) => o.id) }, issues: { some: { status: { in: [...NON_CLOSED] } } } },
      include,
    });
    const seen = new Set(newest.map((o) => o.id));
    orders = [...newest, ...older.filter((o) => !seen.has(o.id))]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.number - a.number);
  }
  return { orders: orders.map(toView), pendingCount, truncated, issueCount, unreadIssueCount: counts.unread };
}

// The status change is a conditional update (still PENDING), so of two requests racing for the
// same order exactly one changes a row. Stock and the discount code's use go back only for that one, in the same transaction.
export async function changeOrderStatus(publicKey: string, number: number, action: 'fulfill' | 'cancel'): Promise<OwnerOrderView> {
  if (!Number.isInteger(number) || number < 1 || number > MAX_ORDER_NUMBER) throw new ApiError(404, 'Order not found');
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { number, store: { user: { publicKey } } }, include: { items: { orderBy: { id: 'asc' } }, issues: NEWEST_ISSUE, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] } } });
    if (!order) throw new ApiError(404, 'Order not found');
    const status: OrderStatusName = action === 'fulfill' ? 'FULFILLED' : 'CANCELLED';
    // statusChangedAt starts the 15-day window for raising an issue; it moves only with the status.
    const changed = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status, statusChangedAt: new Date() } });
    if (changed.count !== 1) throw new ApiError(409, 'Only pending orders can be changed.');
    if (action === 'cancel') {
      for (const item of order.items) {
        // A product deleted since the order has no id left here; there is nothing to return.
        if (item.productId) await tx.product.updateMany({ where: { id: item.productId, storeId: order.storeId }, data: { inventory: { increment: item.quantity } } });
      }
      // The order's use of its discount code goes back too. A code deleted since has no id left; the count never goes below 0.
      if (order.discountCodeId) {
        await tx.discountCode.updateMany({ where: { id: order.discountCodeId, storeId: order.storeId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      }
    }
    return toView({ ...order, status });
  });
}
