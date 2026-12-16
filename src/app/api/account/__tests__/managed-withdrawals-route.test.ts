/** @jest-environment node */
import { GET, POST } from '@/app/api/account/managed-wallet/withdrawals/route';
import { DELETE } from '@/app/api/account/route';
import { deleteOwnerAccount } from '@/lib/account/deleteOwner';
import { ApiError } from '@/lib/auth/http';
import { cookieName, requireOwner, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { assertWalletEmptied, readManagedWallet, startWithdrawal } from '@/lib/managedWallet/withdraw';

jest.mock('@/lib/auth/session', () => ({ ...jest.requireActual('@/lib/auth/session'), requireOwner: jest.fn() }));
jest.mock('@/lib/managedWallet/withdraw', () => ({ assertWalletEmptied: jest.fn(), readManagedWallet: jest.fn(), startWithdrawal: jest.fn() }));
jest.mock('@/lib/account/deleteOwner', () => ({ deleteOwnerAccount: jest.fn() }));
jest.mock('@/lib/rateLimit', () => ({ enforceLimit: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: { ownerSession: { findUnique: jest.fn() } } }));

const m = (fn: unknown) => fn as jest.Mock;
const TOKEN = 'a'.repeat(64);
const URL_ = 'http://localhost:3000/api/account/managed-wallet/withdrawals';
const body = { id: 'i', assetCode: 'XLM', amount: '1', destination: 'G' };
const post = () => new Request(URL_, { method: 'POST', headers: { cookie: `${cookieName('session')}=${TOKEN}` }, body: JSON.stringify(body) });
const signedIn = (minutesAgo: number) => m(prisma.ownerSession.findUnique).mockResolvedValue({ createdAt: new Date(Date.now() - minutesAgo * 60_000) });

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  process.env.FYSTACK_API_KEY = 'k'; process.env.FYSTACK_API_SECRET = 's';
  m(requireOwner).mockResolvedValue({ userId: 'user-1' });
  m(startWithdrawal).mockResolvedValue({ id: 'i', state: 'pending' });
  signedIn(1);
});
afterAll(() => { delete process.env.FYSTACK_API_KEY; delete process.env.FYSTACK_API_SECRET; });

test('shows the wallet of the signed-in account', async () => {
  m(readManagedWallet).mockResolvedValue({ address: 'GX' });
  expect(await (await GET(new Request(URL_))).json()).toEqual({ wallet: { address: 'GX' } });
  expect(readManagedWallet).toHaveBeenCalledWith(expect.anything(), 'user-1', expect.any(Date));
});

test('withdraws soon after signing in', async () => {
  const res = await POST(post());
  expect([res.status, await res.json()]).toEqual([200, { withdrawal: { id: 'i', state: 'pending' } }]);
  expect(startWithdrawal).toHaveBeenCalledWith(expect.anything(), 'user-1', body, expect.any(Date));
  expect(prisma.ownerSession.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: tokenHash(TOKEN) } }));
});

test('an older sign-in has to be renewed first', async () => {
  signedIn(16);
  const res = await POST(post());
  expect([res.status, await res.json()]).toEqual([403, { error: 'To protect your money, sign in again before you withdraw.', code: 'sign_in_again' }]);
  m(prisma.ownerSession.findUnique).mockResolvedValue(null);
  expect((await POST(post())).status).toBe(403);
  expect(startWithdrawal).not.toHaveBeenCalled();
});

test('is not there without the settings', async () => {
  delete process.env.FYSTACK_API_KEY;
  expect((await GET(new Request(URL_))).status).toBe(404);
  expect((await POST(post())).status).toBe(404);
});

test('account deletion checks the wallet first, and passes on the choice to leave the money', async () => {
  const remove = (extra: object) => DELETE(new Request('http://localhost:3000/api/account', { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE', ...extra }) }));
  m(assertWalletEmptied).mockRejectedValueOnce(new ApiError(409, 'Withdraw it first.', 'wallet_not_empty'));
  expect((await remove({})).status).toBe(409);
  expect(assertWalletEmptied).toHaveBeenLastCalledWith(expect.anything(), 'user-1', false);
  expect(deleteOwnerAccount).not.toHaveBeenCalled();
  expect((await remove({ leaveMoney: true })).status).toBe(200);
  expect(assertWalletEmptied).toHaveBeenLastCalledWith(expect.anything(), 'user-1', true);
});
