/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { getPaymentSettings, setPaymentAddress } from '@/lib/paymentSettings';
import { GET, PATCH } from '@/app/api/store/payment-settings/route';

jest.mock('@/lib/db/prisma', () => ({ prisma: { walletSession: { findFirst: jest.fn() } } }));
jest.mock('@/lib/paymentSettings', () => ({ getPaymentSettings: jest.fn(), setPaymentAddress: jest.fn() }));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const ADDR = Keypair.random().publicKey();
const get = (cookie = `sorocart-session=${token}`) => GET(new Request(`${ORIGIN}/api/store/payment-settings`, { headers: { Cookie: cookie } }));
const patch = (body: unknown, over: { origin?: string; cookie?: string; raw?: string } = {}) => PATCH(new Request(`${ORIGIN}/api/store/payment-settings`, {
  method: 'PATCH', headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: over.raw ?? JSON.stringify(body),
}));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  (prisma.walletSession.findFirst as jest.Mock).mockImplementation(async () => ({ publicKey: 'OWNER' }));
  (getPaymentSettings as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false, warnings: [] });
  (setPaymentAddress as jest.Mock).mockResolvedValue({ address: ADDR, isDefault: false });
});

test("GET returns the signed-in wallet's settings privately", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ address: ADDR, isDefault: false, warnings: [] });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getPaymentSettings).toHaveBeenCalledWith('OWNER');
});

test('both routes need a wallet session', async () => {
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await get('')).status).toBe(401);
  expect((await patch({ address: ADDR }, { cookie: '' })).status).toBe(401);
  expect(getPaymentSettings).not.toHaveBeenCalled();
  expect(setPaymentAddress).not.toHaveBeenCalled();
});

test('PATCH saves the address for the session wallet', async () => {
  const res = await patch({ address: ADDR });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ address: ADDR, isDefault: false });
  expect(setPaymentAddress).toHaveBeenCalledWith('OWNER', ADDR);
});

test('PATCH passes null through to reset', async () => {
  await patch({ address: null });
  expect(setPaymentAddress).toHaveBeenCalledWith('OWNER', null);
});

test('PATCH rejects a foreign Origin, an oversize body and a body that is not JSON', async () => {
  expect((await patch({ address: ADDR }, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await patch({ address: 'x'.repeat(5000) })).status).toBe(413);
  expect((await patch(null, { raw: 'not json' })).status).toBe(400);
  expect(setPaymentAddress).not.toHaveBeenCalled();
});

test('a 400 from validation is returned as is', async () => {
  (setPaymentAddress as jest.Mock).mockRejectedValue(new ApiError(400, 'Enter a valid Stellar address (it starts with G).'));
  const res = await patch({ address: 'nope' });
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe('Enter a valid Stellar address (it starts with G).');
});
