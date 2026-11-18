import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { payableAsset } from '@/lib/stellar/payment';
import { paymentsEnabled, usdcIssuer } from '@/lib/stellar/paymentConfig';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { type GeoPoint, storedLocation } from '@/lib/shopper/location';

export const MAX_OWNER_ORDERS = 200;
const MAX_ORDER_NUMBER = 2_147_483_647;

export type OrderStatusName = 'PENDING' | 'FULFILLED' | 'CANCELLED';

export interface OwnerOrderView {
  number: number;
  status: OrderStatusName;
  createdAt: string;
  assetCode: string;
  total: string;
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
  items: { name: string; quantity: number; unitPrice: string; lineTotal: string }[];
}

interface OrderRow {
  number: number; status: string; createdAt: Date; assetCode: string; total: Prisma.Decimal | string;
  name: string; email: string; phone: string; address: string;
  deliveryLat?: Prisma.Decimal | string | null; deliveryLng?: Prisma.Decimal | string | null;
  paymentMemo: string | null; paymentStatus: string; paidAt: Date | null; paidTxHash: string | null; extraTxHashes?: string[];
  items: { name: string; quantity: number; unitPrice: Prisma.Decimal | string }[];
}

const money = (v: Prisma.Decimal | string) => formatMoney(new Prisma.Decimal(v));

// Payable on the network: it has a memo, its asset is one we take, and USDC needs a configured issuer.
function isPayable(order: OrderRow): boolean {
  const asset = payableAsset(order.assetCode);
  return paymentsEnabled() && !!order.paymentMemo && asset !== null && (asset !== 'USDC' || usdcIssuer() !== null);
}

function toView(order: OrderRow): OwnerOrderView {
  return {
    number: order.number,
    status: order.status as OrderStatusName,
    createdAt: order.createdAt.toISOString(),
    assetCode: order.assetCode,
    total: money(order.total),
    name: order.name, email: order.email, phone: order.phone, address: order.address,
    location: storedLocation(order.deliveryLat, order.deliveryLng),
    payable: isPayable(order),
    paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'UNPAID',
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    paidTxHash: order.paidTxHash,
    extraTxHashes: order.extraTxHashes ?? [],
    items: order.items.map((i) => ({
      name: i.name, quantity: i.quantity, unitPrice: money(i.unitPrice), lineTotal: money(new Prisma.Decimal(i.unitPrice).times(i.quantity)),
    })),
  };
}

// Newest first, at most 200. `pendingCount` covers every pending order, not just the ones returned.
export async function listOwnerOrders(publicKey: string): Promise<{ orders: OwnerOrderView[]; pendingCount: number; truncated: boolean }> {
  const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });
  if (!store) return { orders: [], pendingCount: 0, truncated: false };
  // Payments that arrived since the last look are recorded first, so the list is current.
  try { await settleStoreOrders(store.id); } catch { /* the list is still useful without it */ }
  const [rows, pendingCount] = await Promise.all([
    prisma.order.findMany({
      where: { storeId: store.id },
      orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
      take: MAX_OWNER_ORDERS + 1,
      include: { items: true },
    }),
    prisma.order.count({ where: { storeId: store.id, status: 'PENDING' } }),
  ]);
  return { orders: rows.slice(0, MAX_OWNER_ORDERS).map(toView), pendingCount, truncated: rows.length > MAX_OWNER_ORDERS };
}

// The status change is a conditional update (still PENDING), so of two requests racing for the
// same order exactly one changes a row. Stock goes back only for that one, in the same transaction.
export async function changeOrderStatus(publicKey: string, number: number, action: 'fulfill' | 'cancel'): Promise<OwnerOrderView> {
  if (!Number.isInteger(number) || number < 1 || number > MAX_ORDER_NUMBER) throw new ApiError(404, 'Order not found');
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { number, store: { user: { publicKey } } }, include: { items: true } });
    if (!order) throw new ApiError(404, 'Order not found');
    const status: OrderStatusName = action === 'fulfill' ? 'FULFILLED' : 'CANCELLED';
    const changed = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status } });
    if (changed.count !== 1) throw new ApiError(409, 'Only pending orders can be changed.');
    if (action === 'cancel') {
      for (const item of order.items) {
        // A product deleted since the order has no id left here; there is nothing to return.
        if (item.productId) await tx.product.updateMany({ where: { id: item.productId, storeId: order.storeId }, data: { inventory: { increment: item.quantity } } });
      }
    }
    return toView({ ...order, status });
  });
}
