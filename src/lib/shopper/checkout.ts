import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { CartIssue, priceCart } from './cartPricing';
import { newPaymentMemo, payableAsset } from '@/lib/stellar/payment';
import { paymentsEnabled } from '@/lib/stellar/paymentConfig';
import { type GeoPoint, storedLocation } from './location';

export interface Contact { name: string; email: string; phone: string; address: string }

// A checkout that cannot go ahead because of what is in the cart (stock, missing products).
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

// One transaction: re-price from current product rows, take the stock only where enough is left,
// number the order within the store, snapshot the lines and empty the cart. Any failure rolls it all back.
export async function placeOrder(accountId: string, storeId: string, contact: Contact, location: GeoPoint | null = null): Promise<{ number: number }> {
  // A unique payment memo is drawn for each attempt. In the (very unlikely) case it collides with
  // another order's, the whole order is retried with a new one.
  for (let attempt = 0; ; attempt++) {
    try {
      return await placeOrderOnce(accountId, storeId, contact, location);
    } catch (error) {
      const target = (error as { meta?: { target?: unknown } }).meta?.target;
      const memoCollision = (error as { code?: string }).code === 'P2002' && Array.isArray(target) && target.includes('paymentMemo');
      if (!memoCollision || attempt >= 2) throw error;
    }
  }
}

async function placeOrderOnce(accountId: string, storeId: string, contact: Contact, location: GeoPoint | null): Promise<{ number: number }> {
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { accountId }, include: { items: true } });
    if (!cart || cart.items.length === 0) throw new ApiError(400, 'Your cart is empty.');
    const products = await tx.product.findMany({ where: { storeId, id: { in: cart.items.map((i) => i.productId) } } });
    const priced = priceCart(
      cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      products.map((p) => ({ id: p.id, name: p.name, imageUrl: p.imageUrl, priceAmount: p.priceAmount, priceAssetCode: p.priceAssetCode, inventory: p.inventory })),
    );
    if (priced.issues.some((i) => i.code === 'mixed-assets')) throw new CheckoutConflict('Items priced in different currencies cannot be bought together.', priced.issues);
    if (priced.issues.length > 0 || priced.total === null || priced.assetCode === null) {
      throw new CheckoutConflict('Some items in your cart changed. Review your cart and try again.', priced.issues);
    }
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
    const { orderCounter } = await tx.store.update({ where: { id: storeId }, data: { orderCounter: { increment: 1 } }, select: { orderCounter: true } });
    await tx.order.create({
      data: {
        storeId, accountId, number: orderCounter, assetCode: priced.assetCode, total: priced.total, ...contact,
        ...(location ? { deliveryLat: new Prisma.Decimal(location.lat), deliveryLng: new Prisma.Decimal(location.lng) } : {}),
        // Only assets that can be paid on the network get a memo; others are arranged with the store.
        ...(paymentsEnabled() && payableAsset(priced.assetCode) ? { paymentMemo: newPaymentMemo() } : {}),
        items: { create: priced.lines.map((l) => ({ productId: l.productId, name: l.name, unitPrice: l.unitPrice, assetCode: l.assetCode, quantity: l.quantity })) },
      },
    });
    await tx.cart.deleteMany({ where: { id: { in: [cart.id] } } });
    return { number: orderCounter };
  });
}

export interface OrderView {
  number: number; status: string; assetCode: string; total: string; createdAt: string;
  name: string; email: string; phone: string; address: string;
  location: GeoPoint | null;
  items: { name: string; unitPrice: string; quantity: number; lineTotal: string }[];
}

// Only the account that placed the order, on the store it was placed on, can read it.
export async function getOrderView(accountId: string, storeId: string, number: number): Promise<OrderView | null> {
  if (!Number.isInteger(number) || number < 1) return null;
  const order = await prisma.order.findFirst({ where: { storeId, accountId, number }, include: { items: true } });
  if (!order) return null;
  const money = (v: Prisma.Decimal | string | number) => formatMoney(new Prisma.Decimal(v));
  return {
    number: order.number, status: order.status, assetCode: order.assetCode, total: money(order.total), createdAt: order.createdAt.toISOString(),
    name: order.name, email: order.email, phone: order.phone, address: order.address,
    location: storedLocation(order.deliveryLat, order.deliveryLng),
    items: order.items.map((i) => ({ name: i.name, unitPrice: money(i.unitPrice), quantity: i.quantity, lineTotal: money(new Prisma.Decimal(i.unitPrice).times(i.quantity)) })),
  };
}
