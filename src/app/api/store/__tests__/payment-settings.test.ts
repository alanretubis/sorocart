/** @jest-environment node */
import { mockOwner } from '@/lib/auth/__tests__/testRequest';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { getPaymentSettings, setPaymentAddress } from '@/lib/paymentSettings';
import { ensureFirstStore } from '@/lib/stores/create';
import { GET, PATCH } from '@/app/api/store/payment-settings/route';

jest.mock('@/lib/db/prisma', () => ({ prisma: { ownerSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/stores/create', () => ({ ensureFirstStore: jest.fn() }));
jest.mock('@/lib/paymentSettings', () => ({ ...jest.requireActual('@/lib/paymentSettings'), getPaymentSettings: jest.fn(), setPaymentAddress: jest.fn() }));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const ADDR = Keypair.random().publicKey();
const get = (cookie = `sorocart-session=${token}`, query = '') => GET(new Request(`${ORIGIN}/api/store/payment-settings${query}`, { headers: { Cookie: cookie } }));
const patch = (body: unknown, over: { origin?: string; cookie?: string; raw?: string } = {}) => PATCH(new Request(`${ORIGIN}/api/store/payment-settings`, {
  method: 'PATCH', headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: over.raw ?? JSON.stringify(body),
}));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  mockOwner(prisma, () => ({ userId: 'OWNER' }));
  (getPaymentSettings as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false, warnings: [] });
  (setPaymentAddress as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false });
  // Account OWNER owns s1 (first) and s2; FOREIGN owns s-foreign.
  mockStoreTable(prisma.store.findFirst as jest.Mock);
  (ensureFirstStore as jest.Mock).mockResolvedValue({ id: 's1' });
});

test("GET returns the signed-in wallet's settings privately", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ address: ADDR, isDefault: false, warnings: [] });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getPaymentSettings).toHaveBeenCalledWith('s1', 'OWNER');
});

test('an account without a wallet reads and saves with no default wallet', async () => {
  mockOwner(prisma, { userId: 'OWNER', wallet: null, email: 'owner@example.com', method: 'EMAIL' });
  await get();
  expect(getPaymentSettings).toHaveBeenCalledWith('s1', null);
  await patch({ address: ADDR });
  expect(ensureFirstStore).toHaveBeenCalledWith('OWNER');
  expect(setPaymentAddress).toHaveBeenCalledWith('s1', null, ADDR);
});

test('both routes need an owner session', async () => {
  mockOwner(prisma, null);
  expect((await get('')).status).toBe(401);
  expect((await patch({ address: ADDR }, { cookie: '' })).status).toBe(401);
  expect(getPaymentSettings).not.toHaveBeenCalled();
  expect(setPaymentAddress).not.toHaveBeenCalled();
});

test('PATCH without a storeId saves on the first store (created if needed)', async () => {
  const res = await patch({ address: ADDR });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ address: ADDR, isDefault: false });
  expect(ensureFirstStore).toHaveBeenCalledWith('OWNER');
  expect(setPaymentAddress).toHaveBeenCalledWith('s1', 'OWNER', ADDR);
});

test('GET and PATCH with an owned storeId use that store', async () => {
  await get(undefined, '?storeId=s2');
  expect(getPaymentSettings).toHaveBeenCalledWith('s2', 'OWNER');
  await patch({ storeId: 's2', address: null });
  expect(setPaymentAddress).toHaveBeenCalledWith('s2', 'OWNER', null);
  expect(ensureFirstStore).not.toHaveBeenCalled();
});

test('a foreign storeId is 404 Store not found. and nothing is read or saved', async () => {
  for (const res of [await get(undefined, '?storeId=s-foreign'), await patch({ storeId: 's-foreign', address: ADDR })]) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  expect(getPaymentSettings).not.toHaveBeenCalled();
  expect(setPaymentAddress).not.toHaveBeenCalled();
  expect(ensureFirstStore).not.toHaveBeenCalled();
});

test('PATCH rejects a foreign Origin, an oversize body and a body that is not JSON', async () => {
  expect((await patch({ address: ADDR }, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await patch({ address: 'x'.repeat(5000) })).status).toBe(413);
  expect((await patch(null, { raw: 'not json' })).status).toBe(400);
  expect(setPaymentAddress).not.toHaveBeenCalled();
});

test('an invalid address is a 400 before any store is created', async () => {
  const res = await patch({ address: 'nope' });
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe('Enter a valid Stellar address (it starts with G).');
  expect(ensureFirstStore).not.toHaveBeenCalled();
  expect(setPaymentAddress).not.toHaveBeenCalled();
});

test('a 400 from the library is returned as is', async () => {
  (setPaymentAddress as jest.Mock).mockRejectedValue(new ApiError(400, 'Enter a valid Stellar address (it starts with G).'));
  expect((await patch({ address: ADDR })).status).toBe(400);
});
