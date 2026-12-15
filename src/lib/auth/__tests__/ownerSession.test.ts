/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { accountForWallet, createOwnerSession } from '@/lib/auth/ownerSession';
import { getOwner, ownedStoreIfAny, requireOwnedStore, requireOwner, SESSION_SECONDS, tokenHash } from '@/lib/auth/session';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  ownerSession: { create: jest.fn(), findFirst: jest.fn() },
  user: { findUnique: jest.fn(), create: jest.fn() },
} }));

type Row = { tokenHash: string; userId: string; method: string; expiresAt: Date };
type User = { id: string; publicKey: string | null; email: string | null };
let sessions: Map<string, Row>;
let users: Map<string, User>;
const m = (fn: unknown) => fn as jest.Mock;
const request = (token: string | null, method = 'GET', origin = 'http://localhost') => new Request('http://localhost/api/store', {
  method, headers: { Origin: origin, ...(token ? { Cookie: `sorocart-session=${token}` } : {}) },
});

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  sessions = new Map(); users = new Map();
  m(prisma.ownerSession.create).mockImplementation(async ({ data }) => { sessions.set(data.tokenHash, data); return data; });
  m(prisma.ownerSession.findFirst).mockImplementation(async ({ where }) => {
    const row = sessions.get(where.tokenHash);
    if (!row || row.expiresAt <= where.expiresAt.gt) return null;
    const user = users.get(row.userId)!;
    return { ...row, user: { publicKey: user.publicKey, email: user.email } };
  });
});

test('createOwnerSession stores only the token hash with method and 12 h expiry', async () => {
  const before = Date.now();
  const { token, expiresAt } = await createOwnerSession('user-1', 'WALLET');
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(sessions.has(token)).toBe(false);
  const row = sessions.get(tokenHash(token))!;
  expect(row).toEqual({ tokenHash: tokenHash(token), userId: 'user-1', method: 'WALLET', expiresAt });
  expect(SESSION_SECONDS).toBe(12 * 60 * 60);
  expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + SESSION_SECONDS * 1000);
  expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + SESSION_SECONDS * 1000);
});

test('createOwnerSession writes through the given transaction client', async () => {
  const tx = { ownerSession: { create: jest.fn().mockResolvedValue({}) } };
  await createOwnerSession('user-1', 'EMAIL', tx as never);
  expect(tx.ownerSession.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 'user-1', method: 'EMAIL' }) });
  expect(prisma.ownerSession.create).not.toHaveBeenCalled();
});

test('getOwner returns userId, wallet, email and method for a live session, null for an expired or unknown one', async () => {
  users.set('user-1', { id: 'user-1', publicKey: 'GWALLET', email: 'owner@example.com' });
  users.set('user-2', { id: 'user-2', publicKey: null, email: 'mail@example.com' });
  const live = await createOwnerSession('user-1', 'WALLET');
  const emailOnly = await createOwnerSession('user-2', 'EMAIL');
  expect(await getOwner(request(live.token))).toEqual({
    userId: 'user-1', wallet: 'GWALLET', email: 'owner@example.com', method: 'WALLET', expiresAt: live.expiresAt,
  });
  expect(await getOwner(request(emailOnly.token))).toEqual({
    userId: 'user-2', wallet: null, email: 'mail@example.com', method: 'EMAIL', expiresAt: emailOnly.expiresAt,
  });
  sessions.get(tokenHash(live.token))!.expiresAt = new Date(Date.now() - 1000);
  expect(await getOwner(request(live.token))).toBeNull();
  expect(await getOwner(request('c'.repeat(64)))).toBeNull();
  expect(await getOwner(request(null))).toBeNull();
});

test("requireOwner throws 401 'Sign in to continue.' without a session and 403 on a foreign origin for POST", async () => {
  await expect(requireOwner(request(null))).rejects.toMatchObject({ status: 401, message: 'Sign in to continue.' });
  await expect(requireOwner(request(null, 'POST'))).rejects.toMatchObject({ status: 401, message: 'Sign in to continue.' });
  users.set('user-1', { id: 'user-1', publicKey: 'GWALLET', email: null });
  const { token } = await createOwnerSession('user-1', 'GOOGLE');
  await expect(requireOwner(request(token, 'POST', 'https://evil.example'))).rejects.toMatchObject({ status: 403 });
  expect(await requireOwner(request(token, 'POST'))).toEqual({ userId: 'user-1', wallet: 'GWALLET', email: null, method: 'GOOGLE' });
  // A GET is not origin-checked (as before).
  expect(await requireOwner(request(token, 'GET', 'https://evil.example'))).toMatchObject({ userId: 'user-1' });
});

test('accountForWallet finds the account with that wallet or creates a wallet-only one', async () => {
  m(prisma.user.findUnique).mockImplementation(async ({ where }) => (where.publicKey === 'GKNOWN' ? { id: 'user-known' } : null));
  m(prisma.user.create).mockImplementation(async ({ data }) => ({ id: `user-${data.publicKey}` }));
  expect(await accountForWallet('GKNOWN')).toEqual({ id: 'user-known' });
  expect(prisma.user.create).not.toHaveBeenCalled();
  expect(await accountForWallet('GNEW')).toEqual({ id: 'user-GNEW' });
  expect(prisma.user.create).toHaveBeenCalledWith({ data: { publicKey: 'GNEW' }, select: { id: true } });
});

test('accountForWallet returns the account another sign-in created at the same moment', async () => {
  m(prisma.user.findUnique).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'user-raced' });
  m(prisma.user.create).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' }));
  expect(await accountForWallet('GRACE')).toEqual({ id: 'user-raced' });
});

describe('the account a page says it is working as (X-SoroCart-Account)', () => {
  const asAccount = (token: string | null, account: string, method = 'GET', origin = 'http://localhost') => {
    const plain = request(token, method, origin);
    const headers = new Headers(plain.headers);
    headers.set('X-SoroCart-Account', account);
    return new Request(plain, { headers });
  };
  const refused = { status: 409, code: 'account_changed', message: 'You are now signed in to a different account. Reload this page to continue.' };

  test('the session\'s own account passes; another or an empty one is refused, on reads and writes', async () => {
    users.set('user-1', { id: 'user-1', publicKey: null, email: 'owner@example.com' });
    const { token } = await createOwnerSession('user-1', 'EMAIL');
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      expect(await requireOwner(asAccount(token, 'user-1', method))).toMatchObject({ userId: 'user-1' });
      await expect(requireOwner(asAccount(token, 'user-2', method))).rejects.toMatchObject(refused);
      await expect(requireOwner(asAccount(token, '', method))).rejects.toMatchObject(refused);
    }
  });

  test('every helper that takes the request refuses it before looking up a store', async () => {
    users.set('user-1', { id: 'user-1', publicKey: null, email: 'owner@example.com' });
    const { token } = await createOwnerSession('user-1', 'EMAIL');
    // prisma.store is not mocked here, so a store lookup would throw something else.
    for (const storeId of [undefined, 's1']) {
      await expect(ownedStoreIfAny(asAccount(token, 'user-2'), storeId)).rejects.toMatchObject(refused);
      await expect(requireOwnedStore(asAccount(token, 'user-2'), storeId)).rejects.toMatchObject(refused);
    }
  });

  test('it never replaces the session or origin checks', async () => {
    users.set('user-1', { id: 'user-1', publicKey: null, email: 'owner@example.com' });
    const { token } = await createOwnerSession('user-1', 'EMAIL');
    await expect(requireOwner(asAccount(null, 'user-1'))).rejects.toMatchObject({ status: 401 });
    await expect(requireOwner(asAccount(token, 'user-1', 'POST', 'https://evil.example'))).rejects.toMatchObject({ status: 403 });
  });
});
