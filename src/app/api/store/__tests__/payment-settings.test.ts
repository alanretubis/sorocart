/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { getPaymentSettings, setPaymentAddress } from '@/lib/paymentSettings';
import { ensureFirstStore } from '@/lib/stores/create';
import { GET, PATCH } from '@/app/api/store/payment-settings/route';

jest.mock('@/lib/db/prisma', () => ({ prisma: { walletSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() } } }));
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
  (prisma.walletSession.findFirst as jest.Mock).mockImplementation(async () => ({ publicKey: 'OWNER' }));
  (getPaymentSettings as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false, warnings: [] });
  (setPaymentAddress as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false });
  // OWNER owns s1 (first) and s2; FOREIGN owns s-foreign.
  (prisma.store.findFirst as jest.Mock).mockImplementation(async ({ where }: { where: { id?: string; user: { publicKey: string } } }) => {
    const stores = [{ id: 's1', wallet: 'OWNER' }, { id: 's2', wallet: 'OWNER' }, { id: 's-foreign', wallet: 'FOREIGN' }];
    const found = stores.find((s) => (where.id === undefined || s.id === where.id) && s.wallet === where.user.publicKey);
    return found ? { id: found.id, handle: found.id, name: '', createdAt: new Date(), user: { publicKey: found.wallet } } : null;
  });
  (ensureFirstStore as jest.Mock).mockResolvedValue({ id: 's1' });
});

test("GET returns the signed-in wallet's settings privately", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ address: ADDR, isDefault: false, warnings: [] });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getPaymentSettings).toHaveBeenCalledWith('s1', 'OWNER');
});

test('both routes need a wallet session', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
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
