import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { randomToken, readCookie, tokenHash } from '@/lib/auth/session';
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

const findCart = (owner: CartOwner) => {
  if (owner.kind === 'account') return prisma.cart.findUnique({ where: { accountId: owner.accountId }, include: { items: { orderBy: { id: 'asc' } } } });
  return owner.token ? prisma.cart.findUnique({ where: { guestHash: tokenHash(owner.token) }, include: { items: { orderBy: { id: 'asc' } } } }) : Promise.resolve(null);
};

// A shopper signed in to this store owns an account cart. Anyone else (including a shopper
// signed in to another store) is a guest. A guest cart cookie is merged into the account cart
// at once, and the caller clears the cookie.
export async function loadCartOwner(request: Request, storeId: string): Promise<{ owner: CartOwner; clearGuestCookie: boolean }> {
  const guestToken = readCookie(request, 'cart');
  const session = await getShopperSession(request);
  if (session && session.account.storeId === storeId) {
    if (guestToken) await mergeGuestCart(guestToken, session.accountId, storeId);
    return { owner: { kind: 'account', accountId: session.accountId }, clearGuestCookie: guestToken !== null };
  }
  return { owner: { kind: 'guest', token: guestToken }, clearGuestCookie: false };
}

export async function getCartView(owner: CartOwner, storeId: string): Promise<CartView> {
  const cart = await findCart(owner);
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

  let cart = await findCart(owner);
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
  const cart = await findCart(owner);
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
