/** @jest-environment node */
import { GET, POST } from '@/app/api/account/managed-wallet/route';
import { requireOwner } from '@/lib/auth/session';
import { ApiError } from '@/lib/auth/http';
import { createManagedWallet } from '@/lib/managedWallet/create';

jest.mock('@/lib/auth/session', () => ({ ...jest.requireActual('@/lib/auth/session'), requireOwner: jest.fn() }));
jest.mock('@/lib/managedWallet/create', () => ({ createManagedWallet: jest.fn() }));
jest.mock('@/lib/rateLimit', () => ({ enforceLimit: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const m = (fn: unknown) => fn as jest.Mock;
const request = (method: string) => new Request('http://localhost:3000/api/account/managed-wallet', { method });
beforeEach(() => {
  jest.resetAllMocks();
  process.env.FYSTACK_API_KEY = 'k'; process.env.FYSTACK_API_SECRET = 's';
  m(requireOwner).mockResolvedValue({ userId: 'user-1', wallet: null });
});
afterAll(() => { delete process.env.FYSTACK_API_KEY; delete process.env.FYSTACK_API_SECRET; });

test('says whether this deployment offers managed wallets', async () => {
  expect(await (await GET(request('GET'))).json()).toEqual({ offered: true });
  delete process.env.FYSTACK_API_SECRET;
  expect(await (await GET(request('GET'))).json()).toEqual({ offered: false });
});

test('makes a wallet for the signed-in account', async () => {
  m(createManagedWallet).mockResolvedValue('GNEW');
  const res = await POST(request('POST'));
  expect([res.status, await res.json()]).toEqual([200, { wallet: 'GNEW' }]);
  expect(createManagedWallet).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'k' }), 'user-1');
});

test('is not there without the settings, and needs a session', async () => {
  delete process.env.FYSTACK_API_KEY;
  expect((await POST(request('POST'))).status).toBe(404);
  m(requireOwner).mockRejectedValue(new ApiError(401, 'Sign in to continue.'));
  expect((await POST(request('POST'))).status).toBe(401);
  expect((await GET(request('GET'))).status).toBe(401);
  expect(createManagedWallet).not.toHaveBeenCalled();
});
