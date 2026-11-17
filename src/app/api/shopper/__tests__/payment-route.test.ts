/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { GET } from '@/app/api/shopper/orders/[number]/payment/route';
import { getOrderPayment } from '@/lib/shopper/orderPayment';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any
jest.mock('@/lib/shopper/orderPayment', () => ({ getOrderPayment: jest.fn() }));

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const view = { payable: true, paymentStatus: 'UNPAID', memo: 'SC-ABC234DEFG' };
const read = (n: string, store: string, cookie = '') => GET(new Request(`${ORIGIN}/api/shopper/orders/${n}/payment?store=${store}`, { headers: { Cookie: cookie } }), { params: { number: n } });
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  (getOrderPayment as jest.Mock).mockReset().mockResolvedValue(view);
});

test('the placing shopper gets the payment details privately', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  const res = await read('3', 'GA', cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ payment: view });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getOrderPayment).toHaveBeenCalledWith('acc-1', 'st-a', 3);
});

test('a signed-out visitor, a shopper of another store and a bad number get 404 and nothing is read', async () => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await read('3', 'GA')).status).toBe(404);
  expect((await read('3', 'GA', other)).status).toBe(404);
  const mine = signIn('acc-1', 'st-a', 'a'.repeat(64));
  for (const n of ['abc', '0', '-1', '1.5', '99999999999']) expect((await read(n, 'GA', mine)).status).toBe(404);
  expect(getOrderPayment).not.toHaveBeenCalled();
});

test("another shopper's order or an unknown order is a 404", async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  (getOrderPayment as jest.Mock).mockResolvedValue(null);
  expect((await read('9', 'GA', cookie)).status).toBe(404);
});
