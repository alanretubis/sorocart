import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import type { NextResponse } from 'next/server';
import { randomToken, readCookie, setAuthCookie, tokenHash, type CookieKind } from '@/lib/auth/session';
import { formatMoney } from '@/lib/money';
import { CartIssue, priceCart, ProductRow } from './cartPricing';
import { getShopperSession } from './shopperSession';

export const MAX_LINES = 50;
export const MAX_QUANTITY = 99;
export const CART_COOKIE_SECONDS = 30 * 24 * 60 * 60;

export type CartOwner = { kind: 'account'; accountId: string } | { kind: 'guest'; token: string | null };

export interface CartLineView {
  productId: string; name: string; imageUrl: string | null; unitPrice: string; assetCode: string;
  quantity: number; available: number; lineTotal: string;
}
export interface CartView { lines: CartLineView[]; total: string | null; assetCode: string | null; itemCount: number; issues: CartIssue[] }

const EMPTY: CartView = { lines: [], total: null, assetCode: null, itemCount: 0, issues: [] };

const toRow = (p: { id: string; name: string; imageUrl: string | null; priceAmount: number; priceAssetCode: string; inventory: number }): ProductRow =>
  ({ id: p.id, name: p.name, imageUrl: p.imageUrl, priceAmount: p.priceAmount, priceAssetCode: p.priceAssetCode, inventory: p.inventory });

// A guest cookie names one cart, in the store it was made in: in another store the guest has no cart yet
// (adding there starts that store's cart under a new cookie, and the first store's cart is left as it is).
// An account belongs to one store, so its cart is that store's.
const findCart = async (owner: CartOwner, storeId: string) => {
  if (owner.kind === 'account') return prisma.cart.findUnique({ where: { accountId: owner.accountId }, include: { items: { orderBy: { id: 'asc' } } } });
  if (!owner.token) return null;
  const cart = await prisma.cart.findUnique({ where: { guestHash: tokenHash(owner.token) }, include: { items: { orderBy: { id: 'asc' } } } });
  return cart?.storeId === storeId ? cart : null;
};

// A guest has one cart per store, each under its own cookie, so shopping in another store never replaces it.
export function storeCartCookie(storeId: string): CookieKind {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(storeId)) throw new Error('Invalid store id for a cookie name');
  return `cart-${storeId}`;
}

export type CartCookie = { kind: CookieKind; value: string; maxAge: number };
const clear = (kind: CookieKind): CartCookie => ({ kind, value: '', maxAge: 0 });

export function writeCartCookies(response: NextResponse, cookies: CartCookie[]): void {
  for (const c of cookies) setAuthCookie(response, c.kind, c.value, c.maxAge, 'lax');
}

// Before stores had their own cookie a guest had a single `cart` cookie. The store its cart belongs to adopts
// it (moved to that store's cookie, the old one cleared); other stores leave it for that store; a cookie
// that names no cart is cleared.
async function adoptSingleCartCookie(request: Request, storeId: string, cookies: CartCookie[]): Promise<string | null> {
  // `cookies` receives the changes: the store cookie set and the single cookie cleared, or just the clear.
  const token = readCookie(request, 'cart');
  if (!token) return null;
  const cart = await prisma.cart.findUnique({ where: { guestHash: tokenHash(token) }, select: { storeId: true } });
  if (!cart) { cookies.push(clear('cart')); return null; }
  if (cart.storeId !== storeId) return null;
  cookies.push({ kind: storeCartCookie(storeId), value: token, maxAge: CART_COOKIE_SECONDS }, clear('cart'));
  return token;
}

// A shopper signed in to this store owns an account cart. Anyone else (including a shopper signed in to
// another store) is a guest with this store's cart cookie. This store's guest cart is merged into the account
// cart at once and its cookie cleared; other stores' guest carts and cookies are left alone. `cookies` are the
// changes for the caller to write (writeCartCookies).
export async function loadCartOwner(request: Request, storeId: string): Promise<{ owner: CartOwner; cookies: CartCookie[] }> {
  const kind = storeCartCookie(storeId);
  const storeToken = readCookie(request, kind);
  const singleCookie: CartCookie[] = [];
  const guestToken = storeToken ?? await adoptSingleCartCookie(request, storeId, singleCookie);
  const session = await getShopperSession(request);
  if (session && session.account.storeId === storeId) {
    if (guestToken) await mergeGuestCart(guestToken, session.accountId, storeId);
    // The merged cart's cookie is cleared: this store's cookie, or the single cookie it was adopted from.
    const cookies = storeToken ? [clear(kind)] : singleCookie.filter((c) => c.kind === 'cart');
    return { owner: { kind: 'account', accountId: session.accountId }, cookies };
  }
  return { owner: { kind: 'guest', token: guestToken }, cookies: singleCookie };
}

export async function getCartView(owner: CartOwner, storeId: string): Promise<CartView> {
  const cart = await findCart(owner, storeId);
  if (!cart || cart.items.length === 0) return EMPTY;
  const products = await prisma.product.findMany({ where: { storeId, id: { in: cart.items.map((i) => i.productId) } } });
  const priced = priceCart(cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })), products.map(toRow));
  return {
    lines: priced.lines.map((l) => ({
      productId: l.productId, name: l.name, imageUrl: l.imageUrl, unitPrice: formatMoney(l.unitPrice), assetCode: l.assetCode,
      quantity: l.quantity, available: l.available, lineTotal: formatMoney(l.lineTotal),
    })),
    total: priced.total ? formatMoney(priced.total) : null,
    assetCode: priced.assetCode,
    itemCount: priced.lines.reduce((n, l) => n + l.quantity, 0),
    issues: priced.issues,
  };
}

const validQuantity = (q: unknown, min: number): q is number => typeof q === 'number' && Number.isInteger(q) && q >= min && q <= MAX_QUANTITY;

async function removeStaleCarts(): Promise<void> {
  const stale = await prisma.cart.findMany({ where: { updatedAt: { lt: new Date(Date.now() - CART_COOKIE_SECONDS * 1000) } }, select: { id: true }, take: 100 });
  if (stale.length) await prisma.cart.deleteMany({ where: { id: { in: stale.map((c) => c.id) } } });
}

export async function addToCart(owner: CartOwner, storeId: string, productId: string, quantity: number): Promise<{ cartView: CartView; newGuestToken?: string }> {
  if (!validQuantity(quantity, 1)) throw new ApiError(400, 'Choose a quantity between 1 and 99.');
  if (typeof productId !== 'string' || productId.length > 128) throw new ApiError(404, 'Product not found');
  const product = await prisma.product.findFirst({ where: { id: productId, storeId } });
  if (!product) throw new ApiError(404, 'Product not found');
  if (product.inventory <= 0) throw new ApiError(409, 'This product is out of stock.');

  let cart = await findCart(owner, storeId);
  let newGuestToken: string | undefined;
  if (cart) {
    const others = cart.items.filter((i) => i.productId !== productId);
    if (others.length) {
      const rows = await prisma.product.findMany({ where: { storeId, id: { in: others.map((i) => i.productId) } } });
      if (rows.some((r) => r.priceAssetCode !== product.priceAssetCode)) throw new ApiError(409, 'Items priced in different currencies cannot be bought together.');
    }
  }
  const existing = cart?.items.find((i) => i.productId === productId);
  if (!existing && (cart?.items.length ?? 0) >= MAX_LINES) throw new ApiError(400, `A cart can hold up to ${MAX_LINES} different products.`);
  if (existing && existing.quantity >= product.inventory) throw new ApiError(409, `Only ${product.inventory} left.`);

  if (!cart) {
    if (owner.kind === 'account') cart = await prisma.cart.create({ data: { storeId, accountId: owner.accountId }, include: { items: { orderBy: { id: 'asc' } } } });
    else { newGuestToken = randomToken(); cart = await prisma.cart.create({ data: { storeId, guestHash: tokenHash(newGuestToken) }, include: { items: { orderBy: { id: 'asc' } } } }); }
  }
  const next = Math.min((existing?.quantity ?? 0) + quantity, product.inventory, MAX_QUANTITY);
  if (existing) await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: next } });
  else await prisma.cartItem.create({ data: { cartId: cart.id, productId, quantity: next } });
  await prisma.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });
  await removeStaleCarts();
  const view = await getCartView(owner.kind === 'guest' && newGuestToken ? { kind: 'guest', token: newGuestToken } : owner, storeId);
  return { cartView: view, newGuestToken };
}

export async function setQuantity(owner: CartOwner, storeId: string, productId: string, quantity: number): Promise<CartView> {
  if (!validQuantity(quantity, 0)) throw new ApiError(400, 'Choose a quantity between 0 and 99.');
  const cart = await findCart(owner, storeId);
  const line = typeof productId === 'string' ? cart?.items.find((i) => i.productId === productId) : undefined;
  if (!cart || !line) throw new ApiError(404, 'That product is not in your cart.');
  if (quantity === 0) await prisma.cartItem.delete({ where: { id: line.id } });
  else {
    const product = await prisma.product.findFirst({ where: { id: productId, storeId } });
    if (!product) throw new ApiError(404, 'Product not found');
    // Raising above the stock is refused; lowering is always allowed, so a shopper can step down to what is left.
    if (quantity > line.quantity && quantity > product.inventory) throw new ApiError(409, `Only ${product.inventory} left.`);
    await prisma.cartItem.update({ where: { id: line.id }, data: { quantity } });
  }
  await prisma.cart.update({ where: { id: cart.id }, data: { updatedAt: new Date() } });
  await removeStaleCarts();
  return getCartView(owner, storeId);
}

// Idempotent: the guest cart is deleted, so a second call finds nothing. The delete comes first and claims the
// guest cart: two reads at once (the header's and the page's, right after sign-in) both try to merge, and the
// second waits on the first's delete, then deletes nothing and stops, instead of adding the items twice or
// failing on the account cart's unique key.
export async function mergeGuestCart(token: string, accountId: string, storeId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const guest = await tx.cart.findUnique({ where: { guestHash: tokenHash(token) }, include: { items: { orderBy: { id: 'asc' } } } });
    if (!guest || guest.storeId !== storeId) return;
    const claimed = await tx.cart.deleteMany({ where: { id: guest.id } });
    if (claimed.count !== 1) return;
    let mine = await tx.cart.findUnique({ where: { accountId }, include: { items: { orderBy: { id: 'asc' } } } });
    if (!mine) mine = await tx.cart.create({ data: { storeId, accountId }, include: { items: { orderBy: { id: 'asc' } } } });
    const products = await tx.product.findMany({ where: { storeId, id: { in: guest.items.map((i) => i.productId) } } });
    for (const item of guest.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product || product.inventory <= 0) continue;
      const existing = mine.items.find((i) => i.productId === item.productId);
      if (!existing && mine.items.length >= MAX_LINES) continue;
      const next = Math.min((existing?.quantity ?? 0) + item.quantity, product.inventory, MAX_QUANTITY);
      if (existing) await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: next } });
      else { const row = await tx.cartItem.create({ data: { cartId: mine.id, productId: item.productId, quantity: next } }); mine.items.push(row); }
    }
    await tx.cart.update({ where: { id: mine.id }, data: { updatedAt: new Date() } });
  });
}
