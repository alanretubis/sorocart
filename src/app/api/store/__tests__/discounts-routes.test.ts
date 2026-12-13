/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { createDiscount, listDiscounts, setDiscountActive } from '@/lib/discounts/store';
import { GET, POST } from '@/app/api/store/discounts/route';
import { PATCH } from '@/app/api/store/discounts/[id]/route';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({ prisma: { walletSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/discounts/store', () => ({ listDiscounts: jest.fn(), createDiscount: jest.fn(), setDiscountActive: jest.fn() }));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const view = { id: 'd1', code: 'SUMMER10', active: true };
const req = (method: string, body?: unknown, over: { origin?: string; cookie?: string; query?: string } = {}) => new Request(`${ORIGIN}/api/store/discounts${over.query ?? ''}`, {
  method, headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: body === undefined ? undefined : JSON.stringify(body),
});
const patch = (body: unknown, over: { origin?: string; cookie?: string; query?: string } = {}) => PATCH(req('PATCH', body, over), { params: Promise.resolve({ id: 'd1' }) });

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  (prisma.walletSession.findFirst as jest.Mock).mockImplementation(async () => ({ publicKey: 'OWNER' }));
  (listDiscounts as jest.Mock).mockResolvedValue([view]);
  (createDiscount as jest.Mock).mockResolvedValue(view);
  (setDiscountActive as jest.Mock).mockResolvedValue({ ...view, active: false });
  mockStoreTable(prisma.store.findFirst as jest.Mock);
});

test('GET lists the session wallet codes privately', async () => {
  const res = await GET(req('GET'));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ discounts: [view] });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(listDiscounts).toHaveBeenCalledWith('s1');
});

test('every route needs a wallet session', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await GET(req('GET', undefined, { cookie: '' }))).status).toBe(401);
  expect((await POST(req('POST', { code: 'SUMMER10' }, { cookie: '' }))).status).toBe(401);
  expect((await patch({ active: false }, { cookie: '' })).status).toBe(401);
  expect(listDiscounts).not.toHaveBeenCalled();
  expect(createDiscount).not.toHaveBeenCalled();
  expect(setDiscountActive).not.toHaveBeenCalled();
});

test('POST and PATCH refuse a foreign Origin', async () => {
  expect((await POST(req('POST', { code: 'SUMMER10', kind: 'PERCENT', percent: 10 }, { origin: 'https://evil.example' }))).status).toBe(403);
  expect((await patch({ active: false }, { origin: 'https://evil.example' })).status).toBe(403);
  expect(createDiscount).not.toHaveBeenCalled();
  expect(setDiscountActive).not.toHaveBeenCalled();
});

test('POST creates a code from the parsed terms and answers 201', async () => {
  const res = await POST(req('POST', { code: 'summer10', kind: 'PERCENT', percent: 10, oncePerShopper: true }));
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ discount: view });
  expect(createDiscount).toHaveBeenCalledWith('s1', expect.objectContaining({ code: 'SUMMER10', kind: 'PERCENT', percent: 10, oncePerShopper: true }));
});

test('POST with bad input is a 400 with the rule message', async () => {
  const res = await POST(req('POST', { code: 'no', kind: 'PERCENT', percent: 10 }));
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe('Enter a code of 4 to 32 letters, numbers or dashes.');
  expect(createDiscount).not.toHaveBeenCalled();
});

test('POST passes the duplicate 409 through', async () => {
  (createDiscount as jest.Mock).mockRejectedValue(new ApiError(409, 'A code with that name already exists.'));
  const res = await POST(req('POST', { code: 'SUMMER10', kind: 'PERCENT', percent: 10 }));
  expect(res.status).toBe(409);
  expect((await res.json()).error).toBe('A code with that name already exists.');
});

test('PATCH sets only the active flag', async () => {
  const res = await patch({ active: false, usedCount: 0, code: 'X' });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ discount: { ...view, active: false } });
  expect(setDiscountActive).toHaveBeenCalledWith('s1', 'd1', false);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
});

test('PATCH needs a boolean active', async () => {
  const res = await patch({ active: 'no' });
  expect(res.status).toBe(400);
  expect(setDiscountActive).not.toHaveBeenCalled();
});

test("PATCH of another store's id is the 404 from the store", async () => {
  (setDiscountActive as jest.Mock).mockRejectedValue(new ApiError(404, 'Code not found'));
  expect((await patch({ active: true })).status).toBe(404);
});

test('each route uses the owned storeId it is given', async () => {
  await GET(req('GET', undefined, { query: '?storeId=s2' }));
  expect(listDiscounts).toHaveBeenCalledWith('s2');
  await POST(req('POST', { storeId: 's2', code: 'SUMMER10', kind: 'PERCENT', percent: 10 }));
  expect(createDiscount).toHaveBeenCalledWith('s2', expect.objectContaining({ code: 'SUMMER10' }));
  await patch({ storeId: 's2', active: true });
  expect(setDiscountActive).toHaveBeenCalledWith('s2', 'd1', true);
});

test("another wallet's storeId is 404 Store not found. on every route and the library is not called", async () => {
  for (const res of [
    await GET(req('GET', undefined, { query: '?storeId=s-foreign' })),
    await POST(req('POST', { storeId: 's-foreign', code: 'SUMMER10', kind: 'PERCENT', percent: 10 })),
    await patch({ storeId: 's-foreign', active: true }),
  ]) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  expect(listDiscounts).not.toHaveBeenCalled();
  expect(createDiscount).not.toHaveBeenCalled();
  expect(setDiscountActive).not.toHaveBeenCalled();
});
