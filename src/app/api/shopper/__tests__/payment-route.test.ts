/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { GET, POST } from '@/app/api/shopper/orders/[number]/payment/route';
import { confirmOrderPayment, getOrderPayment } from '@/lib/shopper/orderPayment';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any
jest.mock('@/lib/shopper/orderPayment', () => ({ getOrderPayment: jest.fn(), confirmOrderPayment: jest.fn() }));

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const view = { payable: true, paymentStatus: 'UNPAID', memo: 'SC-ABC234DEFG' };
const read = (n: string, store: string, cookie = '') => GET(new Request(`${ORIGIN}/api/shopper/orders/${n}/payment?store=${store}`, { headers: { Cookie: cookie } }), { params: Promise.resolve({ number: n }) });
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  (getOrderPayment as jest.Mock).mockReset().mockResolvedValue(view);
  (confirmOrderPayment as jest.Mock).mockReset().mockResolvedValue({ ...view, paymentStatus: 'PAID' });
});

test('the placing shopper gets the payment details privately', async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  const res = await read('3', 'store-a', cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ payment: view });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getOrderPayment).toHaveBeenCalledWith('acc-1', 'st-a', 3);
});

test('a signed-out visitor, a shopper of another store and a bad number get 404 and nothing is read', async () => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await read('3', 'store-a')).status).toBe(404);
  expect((await read('3', 'store-a', other)).status).toBe(404);
  const mine = signIn('acc-1', 'st-a', 'a'.repeat(64));
  for (const n of ['abc', '0', '-1', '1.5', '99999999999']) expect((await read(n, 'store-a', mine)).status).toBe(404);
  expect(getOrderPayment).not.toHaveBeenCalled();
});

test("another shopper's order or an unknown order is a 404", async () => {
  const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
  (getOrderPayment as jest.Mock).mockResolvedValue(null);
  expect((await read('9', 'store-a', cookie)).status).toBe(404);
});

describe('POST (the Freighter shortcut)', () => {
  const HASH = 'AB'.repeat(32);
  const post = (n: string, body: unknown, cookie = '', origin: string | null = ORIGIN) => POST(new Request(`${ORIGIN}/api/shopper/orders/${n}/payment`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(origin ? { Origin: origin } : {}) },
  }), { params: Promise.resolve({ number: n }) });

  test('the placing shopper reports a hash; it is checked and the fresh view returned privately', async () => {
    const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
    const res = await post('3', { store: 'store-a', txHash: HASH }, cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ payment: { ...view, paymentStatus: 'PAID' } });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(confirmOrderPayment).toHaveBeenCalledWith('acc-1', 'st-a', 3, HASH.toLowerCase());
  });

  test('a foreign or missing Origin is refused', async () => {
    const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
    expect((await post('3', { store: 'store-a', txHash: HASH }, cookie, 'https://evil.example')).status).toBe(403);
    expect((await post('3', { store: 'store-a', txHash: HASH }, cookie, null)).status).toBe(403);
    expect(confirmOrderPayment).not.toHaveBeenCalled();
  });

  test.each([['too short', 'ab'], ['not hex', 'zz'.repeat(32)], ['missing', undefined], ['a number', 42], ['too long', 'ab'.repeat(33)]])(
    'a malformed hash (%s) is a 400 and nothing is checked', async (_n, txHash) => {
      const cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
      const res = await post('3', { store: 'store-a', txHash }, cookie);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid transaction' });
      expect(confirmOrderPayment).not.toHaveBeenCalled();
    });

  test("signed out, another store's shopper, a bad number, or another shopper's order is a 404", async () => {
    expect((await post('3', { store: 'store-a', txHash: HASH })).status).toBe(404);
    const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
    expect((await post('3', { store: 'store-a', txHash: HASH }, other)).status).toBe(404);
    const mine = signIn('acc-1', 'st-a', 'a'.repeat(64));
    expect((await post('abc', { store: 'store-a', txHash: HASH }, mine)).status).toBe(404);
    expect(confirmOrderPayment).not.toHaveBeenCalled();
    (confirmOrderPayment as jest.Mock).mockResolvedValue(null);
    expect((await post('9', { store: 'store-a', txHash: HASH }, mine)).status).toBe(404);
  });
});
