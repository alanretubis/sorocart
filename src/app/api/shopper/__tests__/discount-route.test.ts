/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { cookieName, tokenHash } from '@/lib/auth/session';
import { POST as check } from '@/app/api/shopper/discount/route';
import { addToCart } from '@/lib/shopper/cart';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const post = (body: unknown, cookie = '', origin = ORIGIN) => new Request(`${ORIGIN}/api/shopper/discount`, { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify(body) });
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};
const dec = (v: string) => new Prisma.Decimal(v);
const code = (over: Record<string, unknown> = {}) => ({
  id: `dc-${db.discountCodes.length + 1}`, storeId: 'st-a', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
  expiresAt: null, maxUses: 50, usedCount: 7, oncePerShopper: false, active: true, createdAt: new Date(), ...over,
});
let cookie: string;

beforeEach(async () => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  db.products.push({ id: 'p1', storeId: 'st-a', name: 'Mug', imageUrl: null, priceAmount: 36.5, priceAssetCode: 'XLM', inventory: 5 });
  cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  await addToCart({ kind: 'account', accountId: 'acc-1' }, 'st-a', 'p1', 1);
});

test('a code that applies answers only the amounts, privately, and takes no use', async () => {
  db.discountCodes.push(code({ minTotal: dec('10'), assetCode: 'XLM', oncePerShopper: true, expiresAt: new Date(Date.now() + 1e9) }));
  const res = await check(post({ store: 'store-a', code: 'summer10' }, cookie));
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await res.json()).toEqual({ code: 'SUMMER10', subtotal: '36.50', discount: '3.65', total: '32.85', assetCode: 'XLM' });
  expect(db.discountCodes[0].usedCount).toBe(7);
});

test.each([
  ['empty', '', [], 'Enter a discount code.'],
  ['unknown', 'NOPE1234', [], "That code isn't valid."],
  ['not a code at all', '!!', [], "That code isn't valid."],
  ['not a string', 42, [], "That code isn't valid."],
  ['too long', 'A'.repeat(33), [], "That code isn't valid."],
  ['deactivated', 'SUMMER10', [{ active: false }], "That code isn't valid."],
  ['for another store', 'SUMMER10', [{ storeId: 'st-b' }], "That code isn't valid."],
  ['expired', 'SUMMER10', [{ expiresAt: new Date(Date.now() - 1000) }], 'That code has expired.'],
  ['used up', 'SUMMER10', [{ maxUses: 7 }], 'That code has been used up.'],
  ['below the minimum', 'SUMMER10', [{ assetCode: 'XLM', minTotal: dec('40') }], 'That code needs an order of at least 40.00 XLM.'],
  ['for another asset', 'SUMMER10', [{ assetCode: 'USDC' }], 'That code is for orders in USDC.'],
  ['as large as the order', 'SUMMER10', [{ kind: 'FIXED', percent: null, amount: dec('36.5'), assetCode: 'XLM' }], "That code can't be used on this order."],
])('a code that is %s is a 400: %s', async (_label, input, rows, message) => {
  for (const over of rows) db.discountCodes.push(code(over));
  const res = await check(post({ store: 'store-a', code: input }, cookie));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: message });
});

test("a code the shopper has already used is a 400: You've already used that code.", async () => {
  db.discountCodes.push(code({ oncePerShopper: true }));
  db.orders.push({ id: 'o1', storeId: 'st-a', accountId: 'acc-1', number: 1, discountCodeId: 'dc-1', status: 'PENDING' });
  const res = await check(post({ store: 'store-a', code: 'SUMMER10' }, cookie));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "You've already used that code." });
});

test('an empty cart is a 400', async () => {
  db.discountCodes.push(code());
  db.carts.length = 0; db.cartItems.length = 0;
  const res = await check(post({ store: 'store-a', code: 'SUMMER10' }, cookie));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'Your cart is empty.' });
});

test('signed out, or signed in to another store, is a 401', async () => {
  db.discountCodes.push(code());
  expect((await check(post({ store: 'store-a', code: 'SUMMER10' }))).status).toBe(401);
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await check(post({ store: 'store-a', code: 'SUMMER10' }, other))).status).toBe(401);
});

test('a foreign Origin is a 403', async () => {
  db.discountCodes.push(code());
  expect((await check(post({ store: 'store-a', code: 'SUMMER10' }, cookie, 'https://evil.example'))).status).toBe(403);
});
