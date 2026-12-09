import { Prisma } from '@prisma/client';
import { formatMoney } from '@/lib/money';

type Amount = Prisma.Decimal | string;

// How an order's discount reads on the shopper's order page and the owner's Orders. An order placed at full price
// (or before discounts existed) has no subtotal stored: its total is the subtotal.
export function orderDiscountView(order: { total: Amount; subtotal: Amount | null; discountCode: string | null; discountAmount: Amount | null }): {
  subtotal: string;
  discount: { code: string; amount: string } | null;
} {
  const money = (v: Amount) => formatMoney(new Prisma.Decimal(v));
  return {
    subtotal: money(order.subtotal ?? order.total),
    discount: order.discountCode && order.discountAmount !== null ? { code: order.discountCode, amount: money(order.discountAmount) } : null,
  };
}
