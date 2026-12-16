/** @jest-environment node */
import { mockOwner } from '@/lib/auth/__tests__/testRequest';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';
import { prepareOwnerRefund, readOwnerRefunds, recordOwnerRefund } from '@/lib/refunds/store';
import { GET, POST } from '../orders/[number]/refunds/route';
import { POST as PREPARE } from '../orders/[number]/refunds/prepare/route';
jest.mock('@/lib/db/prisma', () => ({ prisma: { ownerSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/refunds/store', () => ({ prepareOwnerRefund: jest.fn(), readOwnerRefunds: jest.fn(), recordOwnerRefund: jest.fn() }));
const ORIGIN = 'http://localhost:3000';
const cookie = `sorocart-session=${'a'.repeat(64)}`;
const ctx = { params: Promise.resolve({ number: '1' }) };
const input = { originalPaymentTxHash: 'ab'.repeat(32), amount: '5', txHash: 'cd'.repeat(32) };
const request = (body: unknown = input) => new Request(`${ORIGIN}/api/store/orders/1/refunds`, { method: 'POST', headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = (query = '') => GET(new Request(`${ORIGIN}/api/store/orders/1/refunds${query}`, { headers: { cookie } }), ctx);
beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  mockOwner(prisma, () => ({ userId: 'OWNER' }));
  mockStoreTable(prisma.store.findFirst as jest.Mock);
  (readOwnerRefunds as jest.Mock).mockResolvedValue({ payments: [], records: [] });
  (recordOwnerRefund as jest.Mock).mockResolvedValue({ created: true, refunds: { payments: [], records: [] } });
});
test('gets private stored records through the verified owner identity', async () => {
  const res = await get();
  expect(res.status).toBe(200); expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(readOwnerRefunds).toHaveBeenCalledWith({ storeId: 's1', number: 1 });
  await get('?storeId=s2');
  expect(readOwnerRefunds).toHaveBeenLastCalledWith({ storeId: 's2', number: 1 });
});
test('never forwards claimed owner, recipient, issuer or totals from the browser', async () => {
  expect((await POST(request({ ...input, storeId: 's2', publicKey: 'attacker', toAddress: 'attacker', remaining: '9999' }), ctx)).status).toBe(201);
  expect(recordOwnerRefund).toHaveBeenCalledWith({ storeId: 's2', wallet: 'OWNER', number: 1 }, input);
  (recordOwnerRefund as jest.Mock).mockResolvedValue({ created: false, refunds: { payments: [], records: [] } });
  expect((await POST(request(), ctx)).status).toBe(200);
});
test('prepare and record without a wallet answer 409 wallet_required; reading still works', async () => {
  mockOwner(prisma, { userId: 'OWNER', wallet: null, email: 'owner@example.com', method: 'EMAIL' });
  for (const res of [await PREPARE(request(), ctx), await POST(request(), ctx)]) {
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Connect a wallet to continue.', code: 'wallet_required' });
  }
  expect(prepareOwnerRefund).not.toHaveBeenCalled(); expect(recordOwnerRefund).not.toHaveBeenCalled();
  expect((await get()).status).toBe(200);
});
test('prepare reads the order by store and number; record names the account wallet', async () => {
  (prepareOwnerRefund as jest.Mock).mockResolvedValue({});
  expect((await PREPARE(request({ ...input, storeId: 's2' }), ctx)).status).toBe(200);
  expect(prepareOwnerRefund).toHaveBeenCalledWith({ storeId: 's2', number: 1 }, input.originalPaymentTxHash);
});
test("another account's storeId is 404 Store not found. on read, prepare and record", async () => {
  for (const res of [await get('?storeId=s-foreign'), await PREPARE(request({ ...input, storeId: 's-foreign' }), ctx), await POST(request({ ...input, storeId: 's-foreign' }), ctx)]) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  expect(readOwnerRefunds).not.toHaveBeenCalled(); expect(prepareOwnerRefund).not.toHaveBeenCalled(); expect(recordOwnerRefund).not.toHaveBeenCalled();
});
test.each([401, 403, 404, 409, 422, 429, 503])('returns private error status %i and a retry interval for throttles', async (status) => {
  (recordOwnerRefund as jest.Mock).mockRejectedValue(new ApiError(status, 'Refused'));
  const res = await POST(request(), ctx);
  expect(res.status).toBe(status); expect(res.headers.get('cache-control')).toBe('private, no-store');
  if (status === 429) expect(res.headers.get('retry-after')).toBe('5');
});
test('requires ownership on prepare and record; refuses malformed and oversized bodies', async () => {
  mockOwner(prisma, null);
  expect((await PREPARE(request(), ctx)).status).toBe(401);
  expect((await POST(request(), ctx)).status).toBe(401);
  expect(prepareOwnerRefund).not.toHaveBeenCalled(); expect(recordOwnerRefund).not.toHaveBeenCalled();
  mockOwner(prisma, { userId: 'OWNER' });
  expect((await POST(request({ padding: 'a'.repeat(5000) }), ctx)).status).toBe(413);
  expect((await POST(request(), { params: Promise.resolve({ number: '-1' }) })).status).toBe(404);
});
