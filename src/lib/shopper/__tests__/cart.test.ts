/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { addToCart, CART_COOKIE_SECONDS, getCartView, loadCartOwner, mergeGuestCart, setQuantity, storeCartCookie, type CartOwner } from '@/lib/shopper/cart';
import { createFakeShopperDb, FakeShopperDb } from './fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any
process.env.NEXTAUTH_URL = 'http://localhost:3000';

const product = (id: string, over: Record<string, unknown> = {}) => ({ id, storeId: 'st-a', name: `P-${id}`, imageUrl: null, priceAmount: 2.5, priceAssetCode: 'XLM', inventory: 5, ...over });
const guest = (token: string | null = null): CartOwner => ({ kind: 'guest', token });
const account = (accountId = 'acc-1'): CartOwner => ({ kind: 'account', accountId });

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  db.products.push(product('p1'), product('p2', { priceAmount: 1 }), product('other', { storeId: 'st-b' }));
});

describe('guest cart', () => {
  test('the first add creates a cart and returns a new token whose hash is stored', async () => {
    const { cartView, newGuestToken } = await addToCart(guest(), 'st-a', 'p1', 2);
    expect(newGuestToken).toMatch(/^[a-f0-9]{64}$/);
    expect(db.carts).toEqual([expect.objectContaining({ storeId: 'st-a', guestHash: tokenHash(newGuestToken!) })]);
    expect(JSON.stringify(db.carts)).not.toContain(newGuestToken);
    expect(cartView).toMatchObject({ itemCount: 2, total: '5.00', assetCode: 'XLM', issues: [] });
    expect(cartView.lines[0]).toMatchObject({ productId: 'p1', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' });
  });
  test('adding again increases the quantity, without a new token', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 1);
    const second = await addToCart(guest(first.newGuestToken), 'st-a', 'p1', 2);
    expect(second.newGuestToken).toBeUndefined();
    expect(second.cartView.lines[0].quantity).toBe(3);
    expect(db.carts).toHaveLength(1);
  });
  test('a token that matches no cart starts a fresh cart with a new token', async () => {
    const r = await addToCart(guest('f'.repeat(64)), 'st-a', 'p1', 1);
    expect(r.newGuestToken).toBeDefined();
    expect(r.newGuestToken).not.toBe('f'.repeat(64));
  });
  test('adding beyond stock is a 409 and changes nothing', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 5);
    await expect(addToCart(guest(first.newGuestToken), 'st-a', 'p1', 1)).rejects.toMatchObject({ status: 409, message: 'Only 5 left.' });
    expect(db.cartItems[0].quantity).toBe(5);
  });
  test('an out-of-stock product cannot be added', async () => {
    db.products.push(product('none', { inventory: 0 }));
    await expect(addToCart(guest(), 'st-a', 'none', 1)).rejects.toMatchObject({ status: 409 });
    expect(db.carts).toHaveLength(0);
  });
  test('a guest cart from one store is not used in another store, and stays intact there', async () => {
    db.products.push(product('b1', { storeId: 'st-b' }));
    const a = await addToCart(guest(), 'st-a', 'p1', 2);
    expect((await getCartView(guest(a.newGuestToken), 'st-b')).itemCount).toBe(0);
    const b = await addToCart(guest(a.newGuestToken), 'st-b', 'b1', 1);
    expect(b.newGuestToken).toBeDefined();
    expect(b.newGuestToken).not.toBe(a.newGuestToken);
    expect(b.cartView.lines.map((l) => [l.productId, l.quantity])).toEqual([['b1', 1]]);
    const storeA = db.carts.find((c) => c.guestHash === tokenHash(a.newGuestToken!));
    expect(storeA).toMatchObject({ storeId: 'st-a' });
    expect(db.cartItems.filter((i) => i.cartId === storeA!.id).map((i) => [i.productId, i.quantity])).toEqual([['p1', 2]]);
    expect((await getCartView(guest(a.newGuestToken), 'st-a')).itemCount).toBe(2);
    await expect(setQuantity(guest(a.newGuestToken), 'st-b', 'p1', 0)).rejects.toMatchObject({ status: 404 });
    expect(db.cartItems.filter((i) => i.cartId === storeA!.id)).toHaveLength(1);
  });
  test('a product from another store is a 404 and creates no cart', async () => {
    await expect(addToCart(guest(), 'st-a', 'other', 1)).rejects.toMatchObject({ status: 404 });
    expect(db.carts).toHaveLength(0);
  });
  test.each([[0], [-1], [1.5], [100], ['3'], [NaN]])('quantity %p is rejected with 400 and changes nothing', async (q) => {
    await expect(addToCart(guest(), 'st-a', 'p1', q as number)).rejects.toMatchObject({ status: 400 });
    expect(db.carts).toHaveLength(0);
  });
  test('the 51st distinct line is rejected', async () => {
    for (let i = 0; i < 51; i++) db.products.push(product(`m${i}`, { inventory: 9 }));
    let token: string | undefined;
    for (let i = 0; i < 50; i++) token = (await addToCart(guest(token ?? null), 'st-a', `m${i}`, 1)).newGuestToken ?? token;
    await expect(addToCart(guest(token), 'st-a', 'm50', 1)).rejects.toMatchObject({ status: 400 });
    expect(db.cartItems).toHaveLength(50);
  });
  test('a product priced in a different asset than the cart is a 409', async () => {
    db.products.push(product('usd', { priceAssetCode: 'USDC' }));
    const first = await addToCart(guest(), 'st-a', 'p1', 1);
    await expect(addToCart(guest(first.newGuestToken), 'st-a', 'usd', 1)).rejects.toMatchObject({ status: 409 });
  });
  test('setQuantity changes the quantity, 0 removes the line, above stock is a 409', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 1);
    const owner = guest(first.newGuestToken);
    expect((await setQuantity(owner, 'st-a', 'p1', 4)).lines[0].quantity).toBe(4);
    await expect(setQuantity(owner, 'st-a', 'p1', 6)).rejects.toMatchObject({ status: 409 });
    expect((await setQuantity(owner, 'st-a', 'p1', 0)).lines).toEqual([]);
    expect(db.cartItems).toHaveLength(0);
  });
  test('setQuantity lets a shopper lower a quantity that is still above the stock, but not raise it', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 5);
    const owner = guest(first.newGuestToken);
    db.products.find((p) => p.id === 'p1')!.inventory = 2; // stock fell below what is in the cart
    expect((await setQuantity(owner, 'st-a', 'p1', 4)).lines[0].quantity).toBe(4);
    await expect(setQuantity(owner, 'st-a', 'p1', 5)).rejects.toMatchObject({ status: 409, message: 'Only 2 left.' });
    expect((await setQuantity(owner, 'st-a', 'p1', 2)).issues).toEqual([]);
  });
  test('setQuantity on a product not in the cart is a 404', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 1);
    await expect(setQuantity(guest(first.newGuestToken), 'st-a', 'p2', 1)).rejects.toMatchObject({ status: 404 });
  });
});

describe('cart view', () => {
  test('prices from current product rows and flags missing, out-of-stock and insufficient lines', async () => {
    const first = await addToCart(guest(), 'st-a', 'p1', 3);
    const owner = guest(first.newGuestToken);
    await addToCart(owner, 'st-a', 'p2', 1);
    db.products.find((p) => p.id === 'p1')!.priceAmount = 4; // price raised after adding
    db.products.find((p) => p.id === 'p1')!.inventory = 2; // stock dropped
    let view = await getCartView(owner, 'st-a');
    expect(view.lines[0]).toMatchObject({ unitPrice: '4.00', quantity: 3, available: 2 });
    expect(view.issues.map((i) => i.code)).toEqual(['insufficient-stock']);
    db.products.splice(db.products.findIndex((p) => p.id === 'p2'), 1);
    view = await getCartView(owner, 'st-a');
    expect(view.issues.map((i) => i.code).sort()).toEqual(['insufficient-stock', 'missing']);
  });
  test('an owner with no cart gets an empty view and no cart is created', async () => {
    expect(await getCartView(guest(), 'st-a')).toEqual({ lines: [], total: null, assetCode: null, itemCount: 0, issues: [] });
    expect(db.carts).toHaveLength(0);
  });
});

describe('account cart and merge', () => {
  test('mergeGuestCart adds quantities, caps at stock, deletes the guest cart, and a second call is a no-op', async () => {
    const g = await addToCart(guest(), 'st-a', 'p1', 4);
    await addToCart(account(), 'st-a', 'p1', 3);
    await mergeGuestCart(g.newGuestToken!, 'acc-1', 'st-a');
    expect((await getCartView(account(), 'st-a')).lines[0].quantity).toBe(5);
    expect(db.carts).toHaveLength(1);
    await mergeGuestCart(g.newGuestToken!, 'acc-1', 'st-a');
    expect((await getCartView(account(), 'st-a')).lines[0].quantity).toBe(5);
  });
  test('a merge that finds the guest cart already claimed by a merge running at the same time adds nothing', async () => {
    const g = await addToCart(guest(), 'st-a', 'p1', 2);
    // The other merge read the same guest cart and deleted it first: this one's delete matches no row.
    const realDelete = db.prisma.cart.deleteMany;
    try {
      db.prisma.cart.deleteMany = async () => ({ count: 0 });
      await mergeGuestCart(g.newGuestToken!, 'acc-1', 'st-a');
    } finally {
      db.prisma.cart.deleteMany = realDelete;
    }
    expect(db.carts.filter((c) => c.accountId === 'acc-1')).toHaveLength(0);
    expect(db.cartItems.filter((i) => i.productId === 'p1')).toHaveLength(1);
  });
  test("merging never touches another guest's cart", async () => {
    const mine = await addToCart(guest(), 'st-a', 'p1', 1);
    const theirs = await addToCart(guest(), 'st-a', 'p2', 1);
    await mergeGuestCart(mine.newGuestToken!, 'acc-1', 'st-a');
    expect((await getCartView(guest(theirs.newGuestToken), 'st-a')).lines[0].productId).toBe('p2');
  });
  test('loadCartOwner uses the account for a session on this store and merges and clears this store\'s guest cookie', async () => {
    const g = await addToCart(guest(), 'st-a', 'p2', 2);
    db.accounts.push({ id: 'acc-1', storeId: 'st-a', email: 'a@b.co', name: 'A' });
    db.sessions.set(tokenHash('a'.repeat(64)), { tokenHash: tokenHash('a'.repeat(64)), accountId: 'acc-1', expiresAt: new Date(Date.now() + 1e6) });
    const request = new Request('http://localhost:3000/x', { headers: { Cookie: `${cookieName('shopper')}=${'a'.repeat(64)}; ${cookieName(storeCartCookie('st-a'))}=${g.newGuestToken}` } });
    const { owner, cookies } = await loadCartOwner(request, 'st-a');
    expect(owner).toEqual({ kind: 'account', accountId: 'acc-1' });
    expect(cookies).toEqual([{ kind: storeCartCookie('st-a'), value: '', maxAge: 0 }]);
    expect((await getCartView(owner, 'st-a')).lines[0]).toMatchObject({ productId: 'p2', quantity: 2 });
  });
  test('a session for another store is treated as a guest', async () => {
    db.accounts.push({ id: 'acc-b', storeId: 'st-b', email: 'a@b.co', name: 'A' });
    db.sessions.set(tokenHash('b'.repeat(64)), { tokenHash: tokenHash('b'.repeat(64)), accountId: 'acc-b', expiresAt: new Date(Date.now() + 1e6) });
    const request = new Request('http://localhost:3000/x', { headers: { Cookie: `${cookieName('shopper')}=${'b'.repeat(64)}` } });
    expect((await loadCartOwner(request, 'st-a')).owner).toEqual({ kind: 'guest', token: null });
  });
});

test('stale carts (older than 30 days) are removed on write', async () => {
  const old = await addToCart(guest(), 'st-a', 'p1', 1);
  db.carts[0].updatedAt = new Date(Date.now() - 31 * 24 * 3600 * 1000);
  await addToCart(guest(), 'st-a', 'p2', 1);
  expect(db.carts).toHaveLength(1);
  expect(await getCartView(guest(old.newGuestToken), 'st-a')).toMatchObject({ lines: [] });
});

describe('one guest cart per store (R26)', () => {
  const requestWith = (cookies: Record<string, string>) => new Request('http://localhost:3000/x', {
    headers: { Cookie: Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ') },
  });

  test('each store has its own cart cookie name', () => {
    expect(cookieName(storeCartCookie('st-a'))).toBe('sorocart-cart-st-a');
    expect(storeCartCookie('st-a')).not.toBe(storeCartCookie('st-b'));
    expect(() => storeCartCookie('bad id;')).toThrow();
  });

  test('a guest shopping in A, then B, then A again finds each store\'s own cart', async () => {
    db.products.push(product('b1', { storeId: 'st-b' }));
    const a = await addToCart(guest(), 'st-a', 'p1', 2);
    const b = await addToCart(guest(), 'st-b', 'b1', 1);
    const jar = { [cookieName(storeCartCookie('st-a'))]: a.newGuestToken!, [cookieName(storeCartCookie('st-b'))]: b.newGuestToken! };
    const inA = await loadCartOwner(requestWith(jar), 'st-a');
    expect(inA.cookies).toEqual([]);
    expect((await getCartView(inA.owner, 'st-a')).lines.map((l) => [l.productId, l.quantity])).toEqual([['p1', 2]]);
    const inB = await loadCartOwner(requestWith(jar), 'st-b');
    expect((await getCartView(inB.owner, 'st-b')).lines.map((l) => [l.productId, l.quantity])).toEqual([['b1', 1]]);
  });

  test('an existing single cart cookie is adopted by the store its cart belongs to, then cleared', async () => {
    const legacy = await addToCart(guest(), 'st-a', 'p1', 3);
    const jar = { [cookieName('cart')]: legacy.newGuestToken! };
    const inA = await loadCartOwner(requestWith(jar), 'st-a');
    expect(inA.owner).toEqual({ kind: 'guest', token: legacy.newGuestToken });
    expect(inA.cookies).toEqual([
      { kind: storeCartCookie('st-a'), value: legacy.newGuestToken, maxAge: CART_COOKIE_SECONDS },
      { kind: 'cart', value: '', maxAge: 0 },
    ]);
    expect((await getCartView(inA.owner, 'st-a')).itemCount).toBe(3);
  });

  test('another store leaves the single cart cookie alone for the store it belongs to', async () => {
    const legacy = await addToCart(guest(), 'st-a', 'p1', 3);
    const inB = await loadCartOwner(requestWith({ [cookieName('cart')]: legacy.newGuestToken! }), 'st-b');
    expect(inB.owner).toEqual({ kind: 'guest', token: null });
    expect(inB.cookies).toEqual([]);
  });

  test('a single cart cookie that names no cart is cleared', async () => {
    const inA = await loadCartOwner(requestWith({ [cookieName('cart')]: 'e'.repeat(64) }), 'st-a');
    expect(inA.owner).toEqual({ kind: 'guest', token: null });
    expect(inA.cookies).toEqual([{ kind: 'cart', value: '', maxAge: 0 }]);
  });

  test('signing in to A merges A\'s guest cart only; B\'s guest cart and cookie are untouched', async () => {
    db.products.push(product('b1', { storeId: 'st-b' }));
    const a = await addToCart(guest(), 'st-a', 'p1', 1);
    const b = await addToCart(guest(), 'st-b', 'b1', 1);
    db.accounts.push({ id: 'acc-1', storeId: 'st-a', email: 'a@b.co', name: 'A' });
    db.sessions.set(tokenHash('a'.repeat(64)), { tokenHash: tokenHash('a'.repeat(64)), accountId: 'acc-1', expiresAt: new Date(Date.now() + 1e6) });
    const jar = { [cookieName('shopper')]: 'a'.repeat(64), [cookieName(storeCartCookie('st-a'))]: a.newGuestToken!, [cookieName(storeCartCookie('st-b'))]: b.newGuestToken! };
    const inA = await loadCartOwner(requestWith(jar), 'st-a');
    expect(inA.cookies).toEqual([{ kind: storeCartCookie('st-a'), value: '', maxAge: 0 }]);
    expect((await getCartView(inA.owner, 'st-a')).itemCount).toBe(1);
    const inB = await loadCartOwner(requestWith(jar), 'st-b');
    expect(inB.owner).toEqual({ kind: 'guest', token: b.newGuestToken });
    expect((await getCartView(inB.owner, 'st-b')).itemCount).toBe(1);
  });

  test('a signed-in shopper with an existing single cart cookie for this store gets it merged and the cookie cleared', async () => {
    const legacy = await addToCart(guest(), 'st-a', 'p2', 2);
    db.accounts.push({ id: 'acc-1', storeId: 'st-a', email: 'a@b.co', name: 'A' });
    db.sessions.set(tokenHash('a'.repeat(64)), { tokenHash: tokenHash('a'.repeat(64)), accountId: 'acc-1', expiresAt: new Date(Date.now() + 1e6) });
    const inA = await loadCartOwner(requestWith({ [cookieName('shopper')]: 'a'.repeat(64), [cookieName('cart')]: legacy.newGuestToken! }), 'st-a');
    expect(inA.owner).toEqual({ kind: 'account', accountId: 'acc-1' });
    expect(inA.cookies).toEqual([{ kind: 'cart', value: '', maxAge: 0 }]);
    expect((await getCartView(inA.owner, 'st-a')).lines[0]).toMatchObject({ productId: 'p2', quantity: 2 });
  });
});
