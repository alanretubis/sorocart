/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { GET } from '@/app/api/shopper/orders/route';
import { listShopperOrders } from '@/lib/shopper/orderHistory';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any
jest.mock('@/lib/shopper/orderHistory', () => ({ listShopperOrders: jest.fn() }));

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const list = { orders: [{ number: 1 }], truncated: false };
const read = (store: string, cookie = '') => GET(new Request(`${ORIGIN}/api/shopper/orders?store=${store}`, { headers: { Cookie: cookie } }));
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  (listShopperOrders as jest.Mock).mockReset().mockResolvedValue(list);
});

test("the signed-in shopper gets their orders in this store, privately", async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  const res = await read('store-a', cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(list);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(listShopperOrders).toHaveBeenCalledWith('acc-1', 'st-a');
});

test('signed out, or signed in to another store, is a 401 and nothing is read', async () => {
  const signedOut = await read('store-a');
  expect(signedOut.status).toBe(401);
  expect(await signedOut.json()).toEqual({ error: 'Sign in to see your orders.' });
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await read('store-a', other)).status).toBe(401);
  expect(listShopperOrders).not.toHaveBeenCalled();
});

test('an unpublished or unknown store is a 404', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  expect((await read('store-draft', cookie)).status).toBe(404);
  expect((await read('GNOPE', cookie)).status).toBe(404);
});
