/** @jest-environment node */
import { DELETE as deleteOwner } from '@/app/api/account/route';
import { DELETE as deleteShopper } from '@/app/api/shopper/account/route';
import { deleteOwnerAccount } from '@/lib/account/deleteOwner';
import { deleteShopperAccount } from '@/lib/account/deleteShopper';
import { ApiError } from '@/lib/auth/http';
import { cookieName, requireOwner } from '@/lib/auth/session';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

jest.mock('@/lib/account/deleteOwner', () => ({ deleteOwnerAccount: jest.fn() }));
jest.mock('@/lib/account/deleteShopper', () => ({ deleteShopperAccount: jest.fn() }));
jest.mock('@/lib/auth/session', () => ({ ...jest.requireActual('@/lib/auth/session'), requireOwner: jest.fn() }));
jest.mock('@/lib/shopper/shopperSession', () => ({ getShopperSession: jest.fn() }));
jest.mock('@/lib/shopper/store', () => ({ publishedStoreId: jest.fn() }));
jest.mock('@/lib/managedWallet/withdraw', () => ({ assertWalletEmptied: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const ORIGIN = 'http://localhost:3000';
const m = (fn: unknown) => fn as jest.Mock;
const request = (path: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: 'DELETE', headers: { Origin: origin }, body: JSON.stringify(body) });
const cleared = (res: Response, kind: 'session' | 'shopper') => res.headers.getSetCookie().some((c) => c.startsWith(`${cookieName(kind)}=;`) && /Max-Age=0/.test(c));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  m(requireOwner).mockResolvedValue({ userId: 'user-1' });
  m(publishedStoreId).mockResolvedValue('store-1');
  m(getShopperSession).mockResolvedValue({ accountId: 'shopper-1', account: { storeId: 'store-1' } });
});

test('an owner account is deleted only with the typed word, and the session cookie goes', async () => {
  for (const confirm of [undefined, 'delete', true]) expect((await deleteOwner(request('/api/account', { confirm }))).status).toBe(400);
  expect(deleteOwnerAccount).not.toHaveBeenCalled();
  const res = await deleteOwner(request('/api/account', { confirm: 'DELETE' }));
  expect(res.status).toBe(200);
  expect(deleteOwnerAccount).toHaveBeenCalledWith('user-1', expect.any(Date));
  expect(cleared(res, 'session')).toBe(true);
});

test('a refused owner deletion keeps its message and the session', async () => {
  m(deleteOwnerAccount).mockRejectedValue(new ApiError(409, 'Your stores have 1 pending order.', 'open_work'));
  const res = await deleteOwner(request('/api/account', { confirm: 'DELETE' }));
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: 'Your stores have 1 pending order.', code: 'open_work' });
  expect(cleared(res, 'session')).toBe(false);
});

test('without an owner session nothing is deleted', async () => {
  m(requireOwner).mockRejectedValue(new ApiError(401, 'Sign in to continue.'));
  expect((await deleteOwner(request('/api/account', { confirm: 'DELETE' }))).status).toBe(401);
  expect(deleteOwnerAccount).not.toHaveBeenCalled();
});

test('a shopper deletes only the account of the store named, with the typed word', async () => {
  const body = { store: 'mugs', confirm: 'DELETE' };
  expect((await deleteShopper(request('/api/shopper/account', body, 'https://evil.example'))).status).toBe(403);
  expect((await deleteShopper(request('/api/shopper/account', { store: 'mugs' }))).status).toBe(400);
  m(publishedStoreId).mockResolvedValueOnce('store-2');
  expect((await deleteShopper(request('/api/shopper/account', body))).status).toBe(401);
  m(getShopperSession).mockResolvedValueOnce(null);
  expect((await deleteShopper(request('/api/shopper/account', body))).status).toBe(401);
  expect(deleteShopperAccount).not.toHaveBeenCalled();

  const res = await deleteShopper(request('/api/shopper/account', body));
  expect(res.status).toBe(200);
  expect(deleteShopperAccount).toHaveBeenCalledWith('shopper-1', expect.any(Date));
  expect(cleared(res, 'shopper')).toBe(true);
});
