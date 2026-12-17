import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { orderDiscountView } from '@/lib/discounts/orderDiscount';
import { decide, refreshHeldPayment, refreshHeldPayments } from '@/lib/escrow/held';
import { HELD_SELECT, heldView, RELEASE_AFTER_DAYS, type HeldRow, type HeldView } from '@/lib/escrow/view';
import { later } from '@/lib/later';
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
  // Set when the payment is held until the shopper accepts delivery.
  held?: HeldView | null;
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
  heldPayment?: HeldRow | null;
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
    payable: order.heldPayment ? true : isOrderPayable(order),
    paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    paidTxHash: order.paidTxHash,
    extraTxHashes: order.extraTxHashes ?? [],
    refunds: refundSummary(order),
    held: heldView(order.heldPayment),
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
// ones returned. `truncated` means more than 200 orders exist. `storeId` is a store the caller has verified the session
// wallet owns.
export async function listOwnerOrders(
  storeId: string, now: Date = new Date(),
): Promise<{ orders: OwnerOrderView[]; pendingCount: number; truncated: boolean; issueCount: number; unreadIssueCount: number }> {
  // Payments that arrived since the last look are recorded first, so the list is current.
  try { await settleStoreOrders(storeId); } catch { /* the list is still useful without it */ }
  later(() => refreshHeldPayments({ storeId }, now));
  // A proposal nobody answered for 7 days is saved as closed by this look.
  try { await closeLapsedIssues({ storeId }, now); } catch { /* likewise */ }
  const include = { items: { orderBy: { id: 'asc' } }, issues: NEWEST_ISSUE, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] }, heldPayment: { select: HELD_SELECT } } satisfies Prisma.OrderInclude;
  const [rows, pendingCount, issueCount, counts] = await Promise.all([
    prisma.order.findMany({ where: { storeId }, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }], take: MAX_OWNER_ORDERS + 1, include }),
    prisma.order.count({ where: { storeId, status: 'PENDING' } }),
    prisma.order.count({ where: { storeId, issues: { some: { status: { in: [...NON_CLOSED] } } } } }),
    ownerIssueCounts(storeId, now),
  ]);
  const truncated = rows.length > MAX_OWNER_ORDERS;
  const newest = rows.slice(0, MAX_OWNER_ORDERS);
  let orders = newest;
  if (truncated) {
    const older = await prisma.order.findMany({
      where: { storeId, id: { notIn: newest.map((o) => o.id) }, issues: { some: { status: { in: [...NON_CLOSED] } } } },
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
// `storeId` is a store the caller has verified the session wallet owns.
export async function changeOrderStatus(storeId: string, number: number, action: 'fulfill' | 'cancel'): Promise<OwnerOrderView> {
  if (!Number.isInteger(number) || number < 1 || number > MAX_ORDER_NUMBER) throw new ApiError(404, 'Order not found');
  const { view, heldOrderId } = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { number, storeId }, include: { items: { orderBy: { id: 'asc' } }, issues: NEWEST_ISSUE, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] }, heldPayment: { select: HELD_SELECT } } });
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
    if (!order.heldPayment) return { view: toView({ ...order, status }), heldOrderId: null };
    // Held money follows the order: back to the shopper, or to the store if the shopper never answers.
    if (action === 'cancel') await decide(tx, order.id, 'REFUND');
    else await tx.heldPayment.updateMany({ where: { orderId: order.id, intent: null }, data: { releaseAfter: new Date(Date.now() + RELEASE_AFTER_DAYS * 24 * 60 * 60 * 1000) } });
    const heldPayment = await tx.heldPayment.findUnique({ where: { orderId: order.id }, select: HELD_SELECT });
    return { view: toView({ ...order, status, heldPayment }), heldOrderId: order.id };
  });
  if (heldOrderId) later(() => refreshHeldPayment(heldOrderId));
  return view;
}
