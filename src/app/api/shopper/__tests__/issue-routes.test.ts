/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { GET as readIssue, POST as open } from '@/app/api/shopper/orders/[number]/issue/route';
import { POST as message } from '@/app/api/shopper/orders/[number]/issue/messages/route';
import { POST as answer } from '@/app/api/shopper/orders/[number]/issue/answer/route';
import { GET as alert } from '@/app/api/shopper/issues/route';
import { openIssue, readShopperIssues, shopperAnswer, shopperIssueAlert, shopperMessage } from '@/lib/issues/store';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any
jest.mock('@/lib/issues/store', () => ({
  readShopperIssues: jest.fn(), openIssue: jest.fn(), shopperMessage: jest.fn(), shopperAnswer: jest.fn(), shopperIssueAlert: jest.fn(),
}));

const ORIGIN = 'http://localhost:3000';
process.env.NEXTAUTH_URL = ORIGIN;
const thread = { issue: null };
const signIn = (accountId: string, storeId: string, token: string) => {
  db.accounts.push({ id: accountId, storeId, email: `${accountId}@b.co`, name: accountId });
  db.sessions.set(tokenHash(token), { tokenHash: tokenHash(token), accountId, expiresAt: new Date(Date.now() + 1e6) });
  return `${cookieName('shopper')}=${token}`;
};
const ctx = (n: string) => ({ params: Promise.resolve({ number: n }) });
const get = (n: string, query: string, cookie = '') => readIssue(new Request(`${ORIGIN}/api/shopper/orders/${n}/issue?${query}`, { headers: { Cookie: cookie } }), ctx(n));
const post = (fn: typeof open, n: string, body: unknown, over: { origin?: string; cookie?: string } = {}) => fn(
  new Request(`${ORIGIN}/api/shopper/orders/${n}/issue`, { method: 'POST', headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? '' }, body: JSON.stringify(body) }), ctx(n),
);
const writers = [
  ['open', open, openIssue, { reason: 'OTHER', body: 'hi' }],
  ['message', message, shopperMessage, { body: 'hi' }],
  ['answer', answer, shopperAnswer, { answer: 'confirm' }],
] as const;
const store = (n: unknown) => n as jest.Mock;
let cookie: string;

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const f of [readShopperIssues, openIssue, shopperMessage, shopperAnswer]) store(f).mockReset().mockResolvedValue(thread);
  store(shopperIssueAlert).mockReset().mockResolvedValue(true);
  cookie = signIn('acc-1', 'st-a', 'a'.repeat(64));
});

test('GET reads the thread privately, saving unless poll=1', async () => {
  const res = await get('7', 'store=store-a', cookie);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(thread);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(readShopperIssues).toHaveBeenLastCalledWith({ accountId: 'acc-1', storeId: 'st-a', number: 7 }, expect.any(Date), { save: true });
  await get('7', 'store=store-a&poll=1', cookie);
  expect(readShopperIssues).toHaveBeenLastCalledWith(expect.anything(), expect.any(Date), { save: false });
  await get('7', 'store=store-a&poll=true', cookie);
  expect(readShopperIssues).toHaveBeenLastCalledWith(expect.anything(), expect.any(Date), { save: true });
});

test.each(writers)('POST %s runs for the session account; open is 201, the others 200', async (name, fn, lib, body) => {
  const res = await post(fn, '7', { store: 'store-a', ...body }, { cookie });
  expect(res.status).toBe(name === 'open' ? 201 : 200);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(store(lib).mock.calls[0][0]).toEqual({ accountId: 'acc-1', storeId: 'st-a', number: 7 });
});

test('only the named fields reach the store functions', async () => {
  const extra = { status: 'CLOSED', accountId: 'other', author: 'STORE' };
  await post(open, '7', { store: 'store-a', reason: 'REFUND', body: 'x', ...extra }, { cookie });
  expect(store(openIssue).mock.calls[0][1]).toEqual({ reason: 'REFUND', body: 'x' });
  await post(message, '7', { store: 'store-a', body: 'y', ...extra }, { cookie });
  expect(store(shopperMessage).mock.calls[0][1]).toBe('y');
  await post(answer, '7', { store: 'store-a', answer: 'reopen', ...extra }, { cookie });
  expect(store(shopperAnswer).mock.calls[0][1]).toBe('reopen');
});

test.each([[{}], [{ answer: 'close' }], [{ answer: 5 }], [{ answer: 'toString' }]])('answer %j is a 400 "Choose an answer." and the store is not called', async (body) => {
  const res = await post(answer, '7', { store: 'store-a', ...body }, { cookie });
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe('Choose an answer.');
  expect(shopperAnswer).not.toHaveBeenCalled();
});

test.each(writers)('POST %s without a same-origin request is 403 and writes nothing', async (_n, fn, lib, body) => {
  expect((await post(fn, '7', { store: 'store-a', ...body }, { cookie, origin: 'https://evil.example' })).status).toBe(403);
  expect(lib).not.toHaveBeenCalled();
});

test.each(writers)('POST %s: no session, another store, bad number or unpublished store is 404', async (_n, fn, lib, body) => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  const bodyA = { store: 'store-a', ...body };
  expect((await post(fn, '7', bodyA)).status).toBe(404);
  expect((await post(fn, '7', bodyA, { cookie: other })).status).toBe(404);
  for (const n of ['abc', '1.5', '-1', '1234567890']) expect((await post(fn, n, bodyA, { cookie })).status).toBe(404);
  expect((await post(fn, '7', { ...body, store: 'store-draft' }, { cookie })).status).toBe(404);
  expect((await post(fn, '7', { ...body, store: 'GNOPE' }, { cookie })).status).toBe(404);
  expect(lib).not.toHaveBeenCalled();
});

test('GET: no session, another store, bad number or unpublished store is 404 and reads nothing', async () => {
  const other = signIn('acc-b', 'st-b', 'b'.repeat(64));
  expect((await get('7', 'store=store-a')).status).toBe(404);
  expect((await get('7', 'store=store-a', other)).status).toBe(404);
  expect((await get('abc', 'store=store-a', cookie)).status).toBe(404);
  expect((await get('7', 'store=store-draft', cookie)).status).toBe(404);
  expect(readShopperIssues).not.toHaveBeenCalled();
});

test('store errors are returned with their status', async () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  store(shopperMessage).mockRejectedValueOnce(new ApiError(409, 'This issue has changed. Reload to see the latest.'));
  const res = await post(message, '7', { store: 'store-a', body: 'x' }, { cookie });
  expect(res.status).toBe(409);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
});

test('GET /api/shopper/issues returns the alert privately; signed out or another store is 401', async () => {
  const read = (store: string, c = '') => alert(new Request(`${ORIGIN}/api/shopper/issues?store=${store}`, { headers: { Cookie: c } }));
  const res = await read('store-a', cookie);
  expect(await res.json()).toEqual({ alert: true });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(shopperIssueAlert).toHaveBeenCalledWith('acc-1', 'st-a', expect.any(Date));
  const signedOut = await read('store-a');
  expect(signedOut.status).toBe(401);
  expect((await signedOut.json()).error).toBe('Sign in to see your orders.');
  expect((await read('store-a', signIn('acc-b', 'st-b', 'b'.repeat(64)))).status).toBe(401);
  expect((await read('store-draft', cookie)).status).toBe(404);
});
