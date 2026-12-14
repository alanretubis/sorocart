/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { changeOrderStatus, listOwnerOrders } from '@/lib/ownerOrders';
import { GET } from '@/app/api/store/orders/route';
import { PATCH } from '@/app/api/store/orders/[number]/route';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({ prisma: { walletSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/ownerOrders', () => ({ listOwnerOrders: jest.fn(), changeOrderStatus: jest.fn() }));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const view = { number: 1, status: 'FULFILLED' };
const get = (cookie = `sorocart-session=${token}`, query = '') => GET(new Request(`${ORIGIN}/api/store/orders${query}`, { headers: { Cookie: cookie } }));
const patch = (n: string, body: unknown, over: { origin?: string; cookie?: string } = {}) => PATCH(
  new Request(`${ORIGIN}/api/store/orders/${n}`, { method: 'PATCH', headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: JSON.stringify(body) }),
  { params: Promise.resolve({ number: n }) },
);

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  (prisma.walletSession.findFirst as jest.Mock).mockImplementation(async () => ({ publicKey: 'OWNER' }));
  (listOwnerOrders as jest.Mock).mockResolvedValue({ orders: [view], pendingCount: 0, truncated: false });
  (changeOrderStatus as jest.Mock).mockResolvedValue(view);
  mockStoreTable(prisma.store.findFirst as jest.Mock);
});

test("GET returns the owner's list privately, for the session's wallet only", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ orders: [view], pendingCount: 0, truncated: false });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(listOwnerOrders).toHaveBeenCalledWith('s1');
  await get(undefined, '?storeId=s2');
  expect(listOwnerOrders).toHaveBeenLastCalledWith('s2');
});

test('GET without a wallet session is 401 and reads nothing', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await get('')).status).toBe(401);
  expect(listOwnerOrders).not.toHaveBeenCalled();
});

test('a shopper-only cookie is not a wallet session (401)', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await get(`sorocart-shopper=${token}`)).status).toBe(401);
  expect(listOwnerOrders).not.toHaveBeenCalled();
});

test.each([['fulfill'], ['cancel']])('PATCH %s returns the updated order for the session wallet', async (action) => {
  const res = await patch('1', { action });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ order: view });
  expect(changeOrderStatus).toHaveBeenCalledWith('s1', 1, action);
});

test.each([[{}], [{ action: 'reopen' }], [{ action: 5 }], [{ status: 'FULFILLED' }]])('PATCH with %j is a 400 and changes nothing', async (body) => {
  expect((await patch('1', body)).status).toBe(400);
  expect(changeOrderStatus).not.toHaveBeenCalled();
});

test('extra body fields such as status and total are ignored', async () => {
  const res = await patch('1', { storeId: 's2', action: 'cancel', status: 'FULFILLED', total: '0.01', publicKey: 'FOREIGN' });
  expect(res.status).toBe(200);
  expect(changeOrderStatus).toHaveBeenCalledWith('s2', 1, 'cancel');
});

test('PATCH with a foreign Origin is 403 and changes nothing', async () => {
  expect((await patch('1', { action: 'cancel' }, { origin: 'https://evil.example' })).status).toBe(403);
  expect(changeOrderStatus).not.toHaveBeenCalled();
});

test('PATCH without a wallet session is 401', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await patch('1', { action: 'cancel' }, { cookie: '' })).status).toBe(401);
  expect(changeOrderStatus).not.toHaveBeenCalled();
});

test.each([['abc'], ['0'], ['-1'], ['1.5'], ['99999999999']])('order number %s is a 404 without calling the library', async (n) => {
  expect((await patch(n, { action: 'cancel' })).status).toBe(404);
  expect(changeOrderStatus).not.toHaveBeenCalled();
});

test('a 409 and a 404 from the library are returned as such', async () => {
  (changeOrderStatus as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'Only pending orders can be changed.'));
  const conflict = await patch('1', { action: 'cancel' });
  expect(conflict.status).toBe(409);
  expect((await conflict.json()).error).toBe('Only pending orders can be changed.');
  (changeOrderStatus as jest.Mock).mockRejectedValueOnce(new ApiError(404, 'Order not found'));
  expect((await patch('2', { action: 'cancel' })).status).toBe(404);
});

test("another wallet's storeId is 404 Store not found. for the list and a status change", async () => {
  for (const res of [await get(undefined, '?storeId=s-foreign'), await patch('1', { storeId: 's-foreign', action: 'cancel' })]) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  expect(listOwnerOrders).not.toHaveBeenCalled();
  expect(changeOrderStatus).not.toHaveBeenCalled();
});
