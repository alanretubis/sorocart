/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { POST as checkout } from '@/app/api/shopper/checkout/route';
import { GET as getOrder } from '@/app/api/shopper/orders/[number]/route';
import { addToCart } from '@/lib/shopper/cart';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const contact = { name: 'Ann Shopper', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City' };
const post = (body: unknown, cookie = '', origin = ORIGIN) => new Request(`${ORIGIN}/api/shopper/checkout`, { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify(body) });
const read = (n: string, store: string, cookie = '') => getOrder(new Request(`${ORIGIN}/api/shopper/orders/${n}?store=${store}`, { headers: { Cookie: cookie } }), { params: { number: n } });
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
  const res = await checkout(post({ store: 'GA', ...contact }));
  expect(res.status).toBe(401);
  expect(db.orders).toHaveLength(0);
});

test('a session for another store is a 401', async () => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await checkout(post({ store: 'GA', ...contact }, other))).status).toBe(401);
});

test('a foreign Origin is a 403', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  expect((await checkout(post({ store: 'GA', ...contact }, cookie, 'https://evil.example'))).status).toBe(403);
});

test('invalid details are a 400 that does not echo the values, and nothing is created', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'GA', ...contact, email: 'private-typo' }, cookie));
  expect(res.status).toBe(400);
  expect(JSON.stringify(await res.json())).not.toContain('private-typo');
  expect(db.orders).toHaveLength(0);
});

test('a valid checkout is a 201 with the number, ignores a tampered price and status, and the shopper can read it back', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 2);
  const res = await checkout(post({ store: 'GA', ...contact, total: '0.01', status: 'FULFILLED', price: 0.01 }, cookie));
  expect(res.status).toBe(201);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await res.json()).toEqual({ number: 1 });
  expect(db.orders[0]).toMatchObject({ status: 'PENDING' });
  expect(db.orders[0].total.toString()).toBe('5');
  const view = await read('1', 'GA', cookie);
  expect((await view.json()).order).toMatchObject({ number: 1, total: '5.00', status: 'PENDING', name: 'Ann Shopper' });
});

test('a delivery pin is saved with the order and read back', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'GA', ...contact, location: { lat: 10.31234567, lng: 123.8854 } }, cookie));
  expect(res.status).toBe(201);
  expect((await (await read('1', 'GA', cookie)).json()).order.location).toEqual({ lat: 10.312346, lng: 123.8854 });
});

test.each([[{ lat: 91, lng: 0 }], ['here'], [{ lat: 'x', lng: 1 }]])('a bad pin (%p) is a 400 with the spec copy and nothing is created', async (location) => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  const res = await checkout(post({ store: 'GA', ...contact, location }, cookie));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'Choose a location on the map again.' });
  expect(db.orders).toHaveLength(0);
});

test('no pin (absent or null) is fine', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  expect((await checkout(post({ store: 'GA', ...contact, location: null }, cookie))).status).toBe(201);
  expect((await (await read('1', 'GA', cookie)).json()).order.location).toBeNull();
});

test('an empty cart is a 400 and a changed cart is a 409 with its issues', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  expect((await checkout(post({ store: 'GA', ...contact }, cookie))).status).toBe(400);
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 4);
  db.products[0].inventory = 1;
  const res = await checkout(post({ store: 'GA', ...contact }, cookie));
  expect(res.status).toBe(409);
  const body = await res.json();
  expect(body.issues).toEqual([expect.objectContaining({ productId: 'p1', code: 'insufficient-stock' })]);
  expect(db.orders).toHaveLength(0);
});

test("another shopper's order, another store's order and a bad number are all 404", async () => {
  const ann = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
  await checkout(post({ store: 'GA', ...contact }, ann));
  const bob = signIn('acc-2', 'st-a', 'c'.repeat(64));
  expect((await read('1', 'GA', bob)).status).toBe(404);
  expect((await read('1', 'GA')).status).toBe(404);
  expect((await read('1', 'GB', ann)).status).toBe(404);
  expect((await read('abc', 'GA', ann)).status).toBe(404);
  expect((await read('0', 'GA', ann)).status).toBe(404);
  expect((await read('1', 'GA', ann)).status).toBe(200);
});
