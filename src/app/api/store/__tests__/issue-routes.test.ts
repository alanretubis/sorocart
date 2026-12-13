/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { GET as readIssue } from '@/app/api/store/orders/[number]/issue/route';
import { POST as message } from '@/app/api/store/orders/[number]/issue/messages/route';
import { POST as propose } from '@/app/api/store/orders/[number]/issue/propose/route';
import { GET as counts } from '@/app/api/store/issues/route';
import { ownerIssueCounts, ownerMessage, proposeResolution, readOwnerIssues } from '@/lib/issues/store';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({ prisma: { walletSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/issues/store', () => ({
  readOwnerIssues: jest.fn(), ownerMessage: jest.fn(), proposeResolution: jest.fn(), ownerIssueCounts: jest.fn(),
}));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const thread = { issue: null };
const ctx = (n: string) => ({ params: Promise.resolve({ number: n }) });
const get = (n: string, query = '', cookie = `sorocart-session=${token}`) => readIssue(new Request(`${ORIGIN}/api/store/orders/${n}/issue${query}`, { headers: { Cookie: cookie } }), ctx(n));
const post = (fn: typeof message, n: string, body: unknown, over: { origin?: string; cookie?: string } = {}) => fn(
  new Request(`${ORIGIN}/api/store/orders/${n}/issue`, { method: 'POST', headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: JSON.stringify(body) }), ctx(n),
);
const writers = [['messages', message, ownerMessage, { body: 'hi' }], ['propose', propose, proposeResolution, { outcome: 'REFUNDED', body: 'hi' }]] as const;
const m = (f: unknown) => f as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  m(prisma.walletSession.findFirst).mockImplementation(async () => ({ publicKey: 'OWNER' }));
  for (const f of [readOwnerIssues, ownerMessage, proposeResolution]) m(f).mockResolvedValue(thread);
  m(ownerIssueCounts).mockResolvedValue({ unread: 2, open: 3 });
  mockStoreTable(m(prisma.store.findFirst));
});

test('GET reads the thread for the session wallet, saving unless poll=1', async () => {
  const res = await get('4');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(thread);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(readOwnerIssues).toHaveBeenLastCalledWith({ storeId: 's1', number: 4 }, expect.any(Date), { save: true });
  await get('4', '?poll=1&storeId=s2');
  expect(readOwnerIssues).toHaveBeenLastCalledWith({ storeId: 's2', number: 4 }, expect.any(Date), { save: false });
});

test.each(writers)('POST %s passes only the named fields', async (_n, fn, lib, body) => {
  const res = await post(fn, '4', { ...body, storeId: 's2', status: 'CLOSED', author: 'SHOPPER', publicKey: 'EVIL' });
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  const [key, input] = m(lib).mock.calls[0];
  expect(key).toEqual({ storeId: 's2', number: 4 });
  expect(input).toEqual('outcome' in body ? { outcome: body.outcome, body: body.body } : body.body);
});

test.each(writers)('POST %s without a wallet session is 401, with a foreign origin 403, and writes nothing', async (_n, fn, lib, body) => {
  m(prisma.walletSession.findFirst).mockResolvedValue(null);
  expect((await post(fn, '4', body, { cookie: '' })).status).toBe(401);
  expect((await post(fn, '4', body, { origin: 'https://evil.example' })).status).toBe(403);
  expect(lib).not.toHaveBeenCalled();
});

test.each(writers)('POST %s with a non-numeric number is 404', async (_n, fn, lib, body) => {
  for (const n of ['abc', '0', '1.5', '99999999999']) expect((await post(fn, n, body)).status).toBe(404);
  expect(lib).not.toHaveBeenCalled();
});

test('GET without a wallet session is 401 and a bad number 404', async () => {
  expect((await get('abc')).status).toBe(404);
  m(prisma.walletSession.findFirst).mockResolvedValue(null);
  const res = await get('4', '', '');
  expect(res.status).toBe(401);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(readOwnerIssues).not.toHaveBeenCalled();
});

test('GET /api/store/issues returns the counts privately; no session is 401', async () => {
  const run = (cookie: string) => counts(new Request(`${ORIGIN}/api/store/issues`, { headers: { Cookie: cookie } }));
  const res = await run(`sorocart-session=${token}`);
  expect(await res.json()).toEqual({ unread: 2, open: 3 });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(ownerIssueCounts).toHaveBeenCalledWith('s1', expect.any(Date));
  m(prisma.walletSession.findFirst).mockResolvedValue(null);
  expect((await run('')).status).toBe(401);
});

test("another wallet's storeId is 404 Store not found. on every issue route and the library is not called", async () => {
  const responses = [
    await get('4', '?storeId=s-foreign'),
    await counts(new Request(`${ORIGIN}/api/store/issues?storeId=s-foreign`, { headers: { Cookie: `sorocart-session=${token}` } })),
    ...await Promise.all(writers.map(([, fn, , body]) => post(fn, '4', { ...body, storeId: 's-foreign' }))),
  ];
  for (const res of responses) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  for (const f of [readOwnerIssues, ownerMessage, proposeResolution, ownerIssueCounts]) expect(f).not.toHaveBeenCalled();
});
