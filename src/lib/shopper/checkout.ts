import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { planTakesOrder } from '@/lib/plans/limits';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { CartIssue, priceCart } from './cartPricing';
import { newPaymentMemo, payableAsset } from '@/lib/stellar/payment';
import { paymentsEnabled } from '@/lib/stellar/paymentConfig';
import { holdingAvailable } from '@/lib/escrow/held';
import { type GeoPoint, storedLocation } from './location';
import { applyDiscount, normalizeCode } from '@/lib/discounts/rules';
import { orderDiscountView } from '@/lib/discounts/orderDiscount';
import { DiscountConflict, INVALID_CODE, redeemInTransaction, termsOf, usedByShopper } from '@/lib/discounts/redeem';

export interface Contact { name: string; email: string; phone: string; address: string }

// A checkout that cannot go ahead because of what is in the cart (stock, missing products).
// The store owner's monthly order limit is reached. Shoppers are not told why.
const NOT_TAKING_ORDERS = "This store isn't taking new orders right now. Please try again later.";

export class CheckoutConflict extends ApiError {
  constructor(message: string, public readonly issues: CartIssue[] = []) { super(409, message); }
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value.trim() : null);

// Reads exactly the four contact fields; anything else in the input (a price, a status) is dropped.
// Messages name the field and never repeat what was typed.
export function parseContact(input: unknown): Contact {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const name = text(body.name);
  if (!name) throw new ApiError(400, 'Enter your name.');
  if (name.length > 100) throw new ApiError(400, 'Name is too long (100 characters at most).');
  const email = text(body.email);
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address.');
  const phone = text(body.phone);
  if (!phone || phone.length < 7 || phone.length > 20 || !/^[0-9+\-() ]+$/.test(phone) || phone.replace(/\D/g, '').length < 5) throw new ApiError(400, 'Enter a valid phone number.');
  const address = text(body.address);
  if (!address || address.length < 5) throw new ApiError(400, 'Enter your delivery address.');
  if (address.length > 500) throw new ApiError(400, 'Address is too long (500 characters at most).');
  return { name, email, phone, address };
}

type CartDb = Pick<Prisma.TransactionClient, 'cart' | 'product'>;

// The account's cart priced from current product rows. A cart that cannot be bought as it is throws.
async function loadPricedCart(db: CartDb, accountId: string, storeId: string) {
  const cart = await db.cart.findUnique({ where: { accountId }, include: { items: { orderBy: { id: 'asc' } } } });
  if (!cart || cart.items.length === 0) throw new ApiError(400, 'Your cart is empty.');
  const products = await db.product.findMany({ where: { storeId, id: { in: cart.items.map((i) => i.productId) } } });
  const priced = priceCart(
    cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    products.map((p) => ({ id: p.id, name: p.name, imageUrl: p.imageUrl, priceAmount: p.priceAmount, priceAssetCode: p.priceAssetCode, inventory: p.inventory })),
  );
  if (priced.issues.some((i) => i.code === 'mixed-assets')) throw new CheckoutConflict('Items priced in different currencies cannot be bought together.', priced.issues);
  if (priced.issues.length > 0 || priced.total === null || priced.assetCode === null) {
    throw new CheckoutConflict('Some items in your cart changed. Review your cart and try again.', priced.issues);
  }
  return { cartId: cart.id, lines: priced.lines, subtotal: priced.total, assetCode: priced.assetCode };
}

// Checks a code against the account's cart, priced as checkout prices it, without taking a use.
// Answers only the amounts; the code's caps, counts and other terms never leave the server.
export async function checkDiscount(
  accountId: string, storeId: string, input: unknown,
): Promise<{ code: string; subtotal: string; discount: string; total: string; assetCode: string }> {
  if (input === undefined || input === null || (typeof input === 'string' && input.trim() === '')) throw new ApiError(400, 'Enter a discount code.');
  const code = typeof input === 'string' && input.length <= 32 ? normalizeCode(input) : null;
  if (!code) throw new ApiError(400, INVALID_CODE.message);
  let cart: Awaited<ReturnType<typeof loadPricedCart>>;
  try { cart = await loadPricedCart(prisma, accountId, storeId); } catch (error) {
    if (error instanceof CheckoutConflict) throw new ApiError(400, error.message);
    throw error;
  }
  const row = await prisma.discountCode.findUnique({ where: { storeId_code: { storeId, code } } });
  if (!row) throw new ApiError(400, INVALID_CODE.message);
  const result = applyDiscount(termsOf(row), cart, new Date(), await usedByShopper(prisma, row, accountId));
  if ('code' in result) throw new ApiError(400, result.message);
  return { code, subtotal: formatMoney(cart.subtotal), discount: formatMoney(result.discount), total: formatMoney(result.total), assetCode: cart.assetCode };
}

// One transaction: re-price from current product rows, take the stock only where enough is left, take one use of the
// discount code if one was sent, number the order within the store, snapshot the lines and empty the cart. Any failure
// rolls it all back.
export async function placeOrder(
  accountId: string, storeId: string, contact: Contact, location: GeoPoint | null = null, discountCode: string | null = null, now: Date = new Date(),
): Promise<{ number: number }> {
  // A unique payment memo is drawn for each attempt. In the (very unlikely) case it collides with
  // another order's, the whole order is retried with a new one. A discount refusal is never retried.
  for (let attempt = 0; ; attempt++) {
    try {
      return await placeOrderOnce(accountId, storeId, contact, location, discountCode, now);
    } catch (error) {
      if (error instanceof DiscountConflict) throw error;
      const target = (error as { meta?: { target?: unknown } }).meta?.target;
      const memoCollision = (error as { code?: string }).code === 'P2002' && Array.isArray(target) && target.includes('paymentMemo');
      if (!memoCollision || attempt >= 2) throw error;
    }
  }
}

// Every checkout in a store queues on the store's order counter (and a busy discount code adds a row lock), so the
// transaction may wait longer than Prisma's 2 s / 5 s defaults before a shopper is told the order could not be placed.
const CHECKOUT_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

async function placeOrderOnce(
  accountId: string, storeId: string, contact: Contact, location: GeoPoint | null, discountCode: string | null, now: Date,
): Promise<{ number: number }> {
  return prisma.$transaction(async (tx) => {
    if (!(await planTakesOrder(tx, storeId, now))) throw new CheckoutConflict(NOT_TAKING_ORDERS);
    const priced = await loadPricedCart(tx, accountId, storeId);
    for (const line of priced.lines) {
      const taken = await tx.product.updateMany({
        where: { id: line.productId, storeId, inventory: { gte: line.quantity } },
        data: { inventory: { decrement: line.quantity } },
      });
      if (taken.count !== 1) {
        throw new CheckoutConflict('Some items in your cart are no longer available in that quantity.', [
          { productId: line.productId, code: 'insufficient-stock', message: `${line.name} is no longer available in that quantity.` },
        ]);
      }
    }
    const discount = discountCode
      ? await redeemInTransaction(tx, { storeId, accountId, code: discountCode, subtotal: priced.subtotal, assetCode: priced.assetCode, now: new Date() })
      : null;
    const { orderCounter, holdPayments } = await tx.store.update({ where: { id: storeId }, data: { orderCounter: { increment: 1 } }, select: { orderCounter: true, holdPayments: true } });
    const held = holdPayments && priced.assetCode === 'USDC' && paymentsEnabled() && holdingAvailable();
    await tx.order.create({
      data: {
        storeId, accountId, number: orderCounter, assetCode: priced.assetCode, ...contact,
        ...(discount
          ? { subtotal: priced.subtotal, total: discount.total, discountCodeId: discount.discountCodeId, discountCode: discount.code, discountAmount: discount.discount }
          : { total: priced.subtotal }),
        ...(location ? { deliveryLat: new Prisma.Decimal(location.lat), deliveryLng: new Prisma.Decimal(location.lng) } : {}),
        // Only assets that can be paid on the network get a memo; others are arranged with the store.
        // A held order has none: it is paid into its own contract, never straight to the store.
        ...(held ? { heldPayment: { create: {} } } : paymentsEnabled() && payableAsset(priced.assetCode) ? { paymentMemo: newPaymentMemo() } : {}),
        items: { create: priced.lines.map((l) => ({ productId: l.productId, name: l.name, unitPrice: l.unitPrice, assetCode: l.assetCode, quantity: l.quantity })) },
      },
    });
    await tx.cart.deleteMany({ where: { id: { in: [priced.cartId] } } });
    return { number: orderCounter };
  }, CHECKOUT_TRANSACTION);
}

export interface OrderView {
  number: number; status: string; assetCode: string; total: string; createdAt: string;
  // The price before any discount (the total for a full-price order), and the code and amount taken off.
  subtotal: string; discount: { code: string; amount: string } | null;
  name: string; email: string; phone: string; address: string;
  location: GeoPoint | null;
  items: { name: string; unitPrice: string; quantity: number; lineTotal: string }[];
}

// Only the account that placed the order, on the store it was placed on, can read it.
export async function getOrderView(accountId: string, storeId: string, number: number): Promise<OrderView | null> {
  if (!Number.isInteger(number) || number < 1) return null;
  const order = await prisma.order.findFirst({ where: { storeId, accountId, number }, include: { items: { orderBy: { id: 'asc' } } } });
  if (!order) return null;
  const money = (v: Prisma.Decimal | string | number) => formatMoney(new Prisma.Decimal(v));
  return {
    number: order.number, status: order.status, assetCode: order.assetCode, total: money(order.total), createdAt: order.createdAt.toISOString(),
    ...orderDiscountView(order),
    name: order.name, email: order.email, phone: order.phone, address: order.address,
    location: storedLocation(order.deliveryLat, order.deliveryLng),
    items: order.items.map((i) => ({ name: i.name, unitPrice: money(i.unitPrice), quantity: i.quantity, lineTotal: money(new Prisma.Decimal(i.unitPrice).times(i.quantity)) })),
  };
}
