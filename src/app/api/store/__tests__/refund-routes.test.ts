/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { prepareOwnerRefund, readOwnerRefunds, recordOwnerRefund } from '@/lib/refunds/store';
import { GET, POST } from '../orders/[number]/refunds/route';
import { POST as PREPARE } from '../orders/[number]/refunds/prepare/route';
jest.mock('@/lib/auth/session', () => ({ requireStoreOwner: jest.fn() }));
jest.mock('@/lib/refunds/store', () => ({ prepareOwnerRefund: jest.fn(), readOwnerRefunds: jest.fn(), recordOwnerRefund: jest.fn() }));
const ctx = { params: Promise.resolve({ number: '1' }) };
const input = { originalPaymentTxHash: 'ab'.repeat(32), amount: '5', txHash: 'cd'.repeat(32) };
const request = (body: unknown = input) => new Request('http://localhost:3000/api/store/orders/1/refunds', { method: 'POST', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify(body) });
beforeEach(() => {
  jest.resetAllMocks();
  (requireStoreOwner as jest.Mock).mockResolvedValue('owner');
  (readOwnerRefunds as jest.Mock).mockResolvedValue({ payments: [], records: [] });
  (recordOwnerRefund as jest.Mock).mockResolvedValue({ created: true, refunds: { payments: [], records: [] } });
});
test('gets private stored records through the verified owner identity', async () => {
  const res = await GET(new Request('http://localhost:3000/api/store/orders/1/refunds'), ctx);
  expect(res.status).toBe(200); expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(readOwnerRefunds).toHaveBeenCalledWith({ publicKey: 'owner', number: 1 });
});
test('never forwards claimed owner, recipient, issuer or totals from the browser', async () => {
  expect((await POST(request({ ...input, publicKey: 'attacker', toAddress: 'attacker', remaining: '9999' }), ctx)).status).toBe(201);
  expect(recordOwnerRefund).toHaveBeenCalledWith({ publicKey: 'owner', number: 1 }, input);
  (recordOwnerRefund as jest.Mock).mockResolvedValue({ created: false, refunds: { payments: [], records: [] } });
  expect((await POST(request(), ctx)).status).toBe(200);
});
test.each([401, 403, 404, 409, 422, 429, 503])('returns private error status %i and a retry interval for throttles', async (status) => {
  (recordOwnerRefund as jest.Mock).mockRejectedValue(new ApiError(status, 'Refused'));
  const res = await POST(request(), ctx);
  expect(res.status).toBe(status); expect(res.headers.get('cache-control')).toBe('private, no-store');
  if (status === 429) expect(res.headers.get('retry-after')).toBe('5');
});
test('requires ownership on prepare and record; refuses malformed and oversized bodies', async () => {
  (requireStoreOwner as jest.Mock).mockRejectedValue(new ApiError(401, 'Verify your wallet'));
  expect((await PREPARE(request(), ctx)).status).toBe(401);
  expect((await POST(request(), ctx)).status).toBe(401);
  expect(prepareOwnerRefund).not.toHaveBeenCalled(); expect(recordOwnerRefund).not.toHaveBeenCalled();
  (requireStoreOwner as jest.Mock).mockResolvedValue('owner');
  expect((await POST(request({ padding: 'a'.repeat(5000) }), ctx)).status).toBe(413);
  expect((await POST(request(), { params: Promise.resolve({ number: '-1' }) })).status).toBe(404);
});
