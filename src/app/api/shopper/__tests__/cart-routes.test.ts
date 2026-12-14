/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { GET as getCart } from '@/app/api/shopper/cart/route';
import { POST as addItem, PATCH as setItem } from '@/app/api/shopper/cart/items/route';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';
import { storeCartCookie } from '@/lib/shopper/cart';
import { loadStoreBilling } from '@/lib/billing/status';

let db: FakeShopperDb;
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const SESSION = 'a'.repeat(64);
const call = (method: string, path: string, body?: unknown, cookie = '', origin = ORIGIN) => new Request(`${ORIGIN}${path}`, {
  method, headers: { Origin: origin, Cookie: cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
// Each store has its own guest cart cookie (R26); these read store-a's.
const A_CART = () => cookieName(storeCartCookie('st-a'));
const setCookie = (res: Response, name = A_CART()) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
const cartCookie = (res: Response, name = A_CART()) => `${name}=${setCookie(res, name)!.split(';')[0].split('=')[1]}`;
const signIn = () => {
  db.accounts.push({ id: 'acc-1', storeId: 'st-a', email: 'a@b.co', name: 'Ann' });
  db.sessions.set(tokenHash(SESSION), { tokenHash: tokenHash(SESSION), accountId: 'acc-1', expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${SESSION}`;
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  db.products.push({ id: 'p1', storeId: 'st-a', name: 'Mug', imageUrl: null, priceAmount: 2.5, priceAssetCode: 'XLM', inventory: 5 });
});

test('GET returns an empty cart for a stranger without creating one, privately', async () => {
  const res = await getCart(call('GET', '/api/shopper/cart?store=store-a'));
  expect(res.status).toBe(200);
  expect((await res.json()).cart).toMatchObject({ lines: [], itemCount: 0 });
  expect(db.carts).toHaveLength(0);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
});

test('an unknown or unpublished store is a 404 everywhere', async () => {
  expect((await getCart(call('GET', '/api/shopper/cart?store=store-draft'))).status).toBe(404);
  expect((await getCart(call('GET', '/api/shopper/cart'))).status).toBe(404);
  expect((await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-draft', productId: 'p1', quantity: 1 }))).status).toBe(404);
});

test('POST creates a guest cart and sets a Lax HttpOnly cart cookie that reads it back', async () => {
  const res = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 2 }));
  expect(res.status).toBe(200);
  expect((await res.json()).cart).toMatchObject({ itemCount: 2, total: '5.00' });
  expect(setCookie(res)).toMatch(/HttpOnly/i);
  expect(setCookie(res)).toMatch(/SameSite=lax/i);
  const again = await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, cartCookie(res)));
  expect((await again.json()).cart.itemCount).toBe(2);
});

test('PATCH sets the quantity and 0 removes the line', async () => {
  const added = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 1 }));
  const cookie = cartCookie(added);
  expect((await (await setItem(call('PATCH', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 3 }, cookie))).json()).cart.itemCount).toBe(3);
  expect((await (await setItem(call('PATCH', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 0 }, cookie))).json()).cart.lines).toEqual([]);
});

test('a signed-in shopper has their own cart, and a guest cookie is merged and cleared on the next GET', async () => {
  const added = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 2 }));
  const guest = cartCookie(added);
  const session = signIn();
  const res = await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, `${session}; ${guest}`));
  expect((await res.json()).cart).toMatchObject({ itemCount: 2 });
  expect(setCookie(res)).toMatch(/Max-Age=0/i);
  expect(db.carts).toHaveLength(1);
  expect(db.carts[0].accountId).toBe('acc-1');
  const next = await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, session));
  expect((await next.json()).cart.itemCount).toBe(2);
});

test('POST and PATCH reject a foreign Origin and change nothing', async () => {
  const body = { store: 'store-a', productId: 'p1', quantity: 1 };
  expect((await addItem(call('POST', '/api/shopper/cart/items', body, '', 'https://evil.example'))).status).toBe(403);
  expect((await setItem(call('PATCH', '/api/shopper/cart/items', body, '', 'https://evil.example'))).status).toBe(403);
  expect(db.carts).toHaveLength(0);
});

test('price, total and unitPrice fields in the body are ignored', async () => {
  const res = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 1, price: 0.01, total: '0.01', unitPrice: '0.01' }));
  expect((await res.json()).cart).toMatchObject({ total: '2.50', lines: [expect.objectContaining({ unitPrice: '2.50' })] });
});

test('bad bodies are rejected: missing store, bad quantity, oversize', async () => {
  expect((await addItem(call('POST', '/api/shopper/cart/items', { productId: 'p1', quantity: 1 }))).status).toBe(404);
  expect((await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 0 }))).status).toBe(400);
  expect((await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'x'.repeat(5000), quantity: 1 }))).status).toBe(413);
  expect(db.carts).toHaveLength(0);
});

test('a guest keeps one cart per store: A, then B, then back to A shows each store\'s own cart', async () => {
  db.products.push({ id: 'p2', storeId: 'st-a2', name: 'Plate', imageUrl: null, priceAmount: 1, priceAssetCode: 'XLM', inventory: 5 });
  const inA = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 2 }));
  const aCookie = cartCookie(inA);
  const inB = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a-two', productId: 'p2', quantity: 1 }, aCookie));
  const B_CART = cookieName(storeCartCookie('st-a2'));
  expect(setCookie(inB)).toBeUndefined(); // store A's cookie is not touched
  const jar = `${aCookie}; ${cartCookie(inB, B_CART)}`;
  const backInA = await (await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, jar))).json();
  expect(backInA.cart.lines.map((l: { productId: string; quantity: number }) => [l.productId, l.quantity])).toEqual([['p1', 2]]);
  const backInB = await (await getCart(call('GET', '/api/shopper/cart?store=store-a-two', undefined, jar))).json();
  expect(backInB.cart.lines.map((l: { productId: string; quantity: number }) => [l.productId, l.quantity])).toEqual([['p2', 1]]);
});

test('a guest\'s existing single cart cookie still finds its cart after the change, and moves to the store cookie', async () => {
  const added = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 2 }));
  const token = setCookie(added)!.split(';')[0].split('=')[1];
  const res = await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, `${cookieName('cart')}=${token}`));
  expect((await res.json()).cart.itemCount).toBe(2);
  expect(setCookie(res)).toContain(`${A_CART()}=${token}`);
  expect(setCookie(res, cookieName('cart'))).toMatch(/Max-Age=0/i);
});

describe('an unavailable store (REQUIRED, after grace)', () => {
  beforeEach(() => jest.clearAllMocks());

  test('adding to the cart is 403 This store is temporarily unavailable.; reading and changing the cart still work', async () => {
    const added = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 2 }));
    expect(added.status).toBe(200);
    const cookie = cartCookie(added);
    db.billing.mode = 'REQUIRED';
    (loadStoreBilling as jest.Mock).mockResolvedValue({ status: 'UNAVAILABLE', until: null, facts: {} });

    const refused = await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 1 }, cookie));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'This store is temporarily unavailable.' });
    expect((await (await getCart(call('GET', '/api/shopper/cart?store=store-a', undefined, cookie))).json()).cart.itemCount).toBe(2);
    const lowered = await setItem(call('PATCH', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 1 }, cookie));
    expect(lowered.status).toBe(200);
  });

  test('outside REQUIRED adding reads only the policy, never the store billing', async () => {
    expect((await addItem(call('POST', '/api/shopper/cart/items', { store: 'store-a', productId: 'p1', quantity: 1 }))).status).toBe(200);
    expect(db.billing.policyReads).toBe(1);
    expect(loadStoreBilling).not.toHaveBeenCalled();
  });
});
