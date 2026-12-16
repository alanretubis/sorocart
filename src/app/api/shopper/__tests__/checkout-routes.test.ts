/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { cookieName, tokenHash } from '@/lib/auth/session';
import { POST as checkout } from '@/app/api/shopper/checkout/route';
import { GET as getOrder } from '@/app/api/shopper/orders/[number]/route';
import { addToCart } from '@/lib/shopper/cart';
import { createFakeShopperDb, FakeShopperDb, WALLET_A } from '@/lib/shopper/__tests__/fakeShopperDb';
import { loadStoreBilling } from '@/lib/billing/status';

let db: FakeShopperDb;
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn(async () => ({ status: 'NOT_REQUIRED', until: null, plan: null })) }));
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const contact = { name: 'Ann Shopper', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City' };
const post = (body: unknown, cookie = '', origin = ORIGIN) => new Request(`${ORIGIN}/api/shopper/checkout`, { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify(body) });
const read = (n: string, store: string, cookie = '') => getOrder(new Request(`${ORIGIN}/api/shopper/orders/${n}?store=${store}`, { headers: { Cookie: cookie } }), { params: Promise.resolve({ number: n }) });
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  db.products.push({ id: 'p1', storeId: 'st-a', name: 'Mug', imageUrl: null, priceAmount: 2.5, priceAssetCode: 'XLM', inventory: 5 });
});

test('a signed-out shopper gets 401 and nothing is created', async () => {
  const res = await checkout(post({ store: 'store-a', ...contact }));
  expect(res.status).toBe(401);
  expect(db.orders).toHaveLength(0);
});

test('a session for another store is a 401', async () => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await checkout(post({ store: 'store-a', ...contact }, other))).status).toBe(401);
});

test('a foreign Origin is a 403', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  expect((await checkout(post({ store: 'store-a', ...contact }, cookie, 'https://evil.example'))).status).toBe(403);
});

test('invalid details are a 400 that does not echo the values, and nothing is created', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'store-a', ...contact, email: 'private-typo' }, cookie));
  expect(res.status).toBe(400);
  expect(JSON.stringify(await res.json())).not.toContain('private-typo');
  expect(db.orders).toHaveLength(0);
});

test('a valid checkout is a 201 with the number, ignores a tampered price and status, and the shopper can read it back', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 2);
  const res = await checkout(post({ store: 'store-a', ...contact, total: '0.01', status: 'FULFILLED', price: 0.01 }, cookie));
  expect(res.status).toBe(201);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await res.json()).toEqual({ number: 1 });
  expect(db.orders[0]).toMatchObject({ status: 'PENDING' });
  expect(db.orders[0].total.toString()).toBe('5');
  const view = await read('1', 'store-a', cookie);
  expect((await view.json()).order).toMatchObject({ number: 1, total: '5.00', status: 'PENDING', name: 'Ann Shopper' });
});

test('a delivery pin is saved with the order and read back', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'store-a', ...contact, location: { lat: 10.31234567, lng: 123.8854 } }, cookie));
  expect(res.status).toBe(201);
  expect((await (await read('1', 'store-a', cookie)).json()).order.location).toEqual({ lat: 10.312346, lng: 123.8854 });
});

test.each([[{ lat: 91, lng: 0 }], ['here'], [{ lat: 'x', lng: 1 }]])('a bad pin (%p) is a 400 with the spec copy and nothing is created', async (location) => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'store-a', ...contact, location }, cookie));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'Choose a location on the map again.' });
  expect(db.orders).toHaveLength(0);
});

test('no pin (absent or null) is fine', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  expect((await checkout(post({ store: 'store-a', ...contact, location: null }, cookie))).status).toBe(201);
  expect((await (await read('1', 'store-a', cookie)).json()).order.location).toBeNull();
});

test('an empty cart is a 400 and a changed cart is a 409 with its issues', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  expect((await checkout(post({ store: 'store-a', ...contact }, cookie))).status).toBe(400);
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 4);
  db.products[0].inventory = 1;
  const res = await checkout(post({ store: 'store-a', ...contact }, cookie));
  expect(res.status).toBe(409);
  const body = await res.json();
  expect(body.issues).toEqual([expect.objectContaining({ productId: 'p1', code: 'insufficient-stock' })]);
  expect(db.orders).toHaveLength(0);
});

test("another shopper's order, another store's order and a bad number are all 404", async () => {
  const ann = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  await checkout(post({ store: 'store-a', ...contact }, ann));
  const bob = signIn('acc-2', 'st-a', 'c'.repeat(64));
  expect((await read('1', 'store-a', bob)).status).toBe(404);
  expect((await read('1', 'store-a')).status).toBe(404);
  expect((await read('1', 'store-b', ann)).status).toBe(404);
  expect((await read('abc', 'store-a', ann)).status).toBe(404);
  expect((await read('0', 'store-a', ann)).status).toBe(404);
  expect((await read('1', 'store-a', ann)).status).toBe(200);
});

describe('discount codes at checkout', () => {
  const code = (over: Record<string, unknown> = {}) => ({
    id: 'dc-1', storeId: 'st-a', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
    expiresAt: null, maxUses: null, usedCount: 0, oncePerShopper: false, active: true, createdAt: new Date(), ...over,
  });
  let cookie: string;
  beforeEach(async () => {
    cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
    await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 2);
  });

  test('the code is normalized; a subtotal, discount or total sent by the browser is ignored', async () => {
    db.discountCodes.push(code());
    const res = await checkout(post({ store: 'store-a', ...contact, discountCode: ' summer10 ', subtotal: '100', discountAmount: '4.99', total: '0.01' }, cookie));
    expect(res.status).toBe(201);
    const order = db.orders[0];
    expect([order.subtotal.toString(), order.discountAmount.toString(), order.total.toString()]).toEqual(['5', '0.5', '4.5']);
    expect(order.discountCode).toBe('SUMMER10');
    const view = (await (await read('1', 'store-a', cookie)).json()).order;
    expect(view).toMatchObject({ subtotal: '5.00', total: '4.50', discount: { code: 'SUMMER10', amount: '0.50' } });
  });

  test("a code from another store is a 409 That code isn't valid. and nothing is placed", async () => {
    db.discountCodes.push(code({ storeId: 'st-b' }));
    const res = await checkout(post({ store: 'store-a', ...contact, discountCode: 'SUMMER10' }, cookie));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That code isn't valid.", discount: 'invalid' });
    expect(db.orders).toHaveLength(0);
    expect(db.products[0].inventory).toBe(5);
    expect(db.discountCodes[0].usedCount).toBe(0);
  });

  test('a code used up meanwhile is a 409 with its message', async () => {
    db.discountCodes.push(code({ maxUses: 1, usedCount: 1 }));
    const res = await checkout(post({ store: 'store-a', ...contact, discountCode: 'SUMMER10' }, cookie));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'That code has been used up.', discount: 'used-up' });
  });

  test.each([[42], [{ code: 'SUMMER10' }], ['A'.repeat(33)], ['!!']])('a discountCode that is not a code (%p) is a 409 invalid', async (discountCode) => {
    db.discountCodes.push(code());
    const res = await checkout(post({ store: 'store-a', ...contact, discountCode }, cookie));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That code isn't valid.", discount: 'invalid' });
    expect(db.orders).toHaveLength(0);
  });

  test.each([[undefined], [null], ['']])('no code (%p) places the order at full price', async (discountCode) => {
    db.discountCodes.push(code({ minTotal: new Prisma.Decimal('1'), assetCode: 'XLM' }));
    const res = await checkout(post({ store: 'store-a', ...contact, discountCode }, cookie));
    expect(res.status).toBe(201);
    expect(db.orders[0].total.toString()).toBe('5');
    expect(db.discountCodes[0].usedCount).toBe(0);
  });
});

test('a second store of the same wallet numbers its own orders from 1, and its shopper reads them by its handle', async () => {
  db.products.push({ id: 'p2', storeId: 'st-a2', name: 'Plate', imageUrl: null, priceAmount: 3, priceAssetCode: 'XLM', inventory: 5 });
  const first = signIn('acc-1', 'st-a', 'a'.repeat(64));
  const second = signIn('acc-2', 'st-a2', 'c'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  expect(await (await checkout(post({ store: 'store-a', ...contact }, first))).json()).toEqual({ number: 1 });
  await addToCart({ kind: 'account', accountId: 'acc-2' }, 'st-a2', 'p2', 1);
  expect(await (await checkout(post({ store: 'store-a-two', ...contact }, second))).json()).toEqual({ number: 1 });
  expect(db.orders.map((o) => [o.storeId, o.number])).toEqual([['st-a', 1], ['st-a2', 1]]);
  expect((await (await read('1', 'store-a-two', second)).json()).order).toMatchObject({ number: 1, total: '3.00' });
  // The first store's session is not a session of the second store.
  expect((await read('1', 'store-a-two', first)).status).toBe(404);
});

test('the old store=<wallet> still means the wallet\'s first store', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  expect((await checkout(post({ store: WALLET_A, ...contact }, cookie))).status).toBe(201);
  expect((await read('1', WALLET_A, cookie)).status).toBe(200);
  expect(db.orders[0].storeId).toBe('st-a');
});

describe('an unavailable store (REQUIRED, after grace)', () => {
  afterAll(() => { (loadStoreBilling as jest.Mock).mockResolvedValue({ status: 'NOT_REQUIRED', until: null, plan: null }); });
  beforeEach(() => {
    (loadStoreBilling as jest.Mock).mockResolvedValue({ status: 'UNAVAILABLE', until: null, plan: null });
  });

  test('checkout is 403 This store is temporarily unavailable. and no order is placed', async () => {
    const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
    await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
    const res = await checkout(post({ store: 'store-a', ...contact }, cookie));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'This store is temporarily unavailable.' });
    expect(db.orders).toHaveLength(0);
  });

  test('an order placed before still reads back', async () => {
    const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
    await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
    (loadStoreBilling as jest.Mock).mockResolvedValueOnce({ status: 'NOT_REQUIRED', until: null, plan: null });
    expect((await checkout(post({ store: 'store-a', ...contact }, cookie))).status).toBe(201);
    const view = await read('1', 'store-a', cookie);
    expect(view.status).toBe(200);
    expect((await view.json()).order).toMatchObject({ number: 1 });
  });
});
