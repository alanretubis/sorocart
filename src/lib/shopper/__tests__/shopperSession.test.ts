/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { cookieName, tokenHash } from '@/lib/auth/session';
import { createShopperSession, deleteShopperSession, getShopperSession, SHOPPER_SESSION_SECONDS } from '@/lib/shopper/shopperSession';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  shopperSession: { create: jest.fn(), findFirst: jest.fn(), deleteMany: jest.fn() },
} }));

process.env.NEXTAUTH_URL = 'http://localhost';
const account = { id: 'acc1', storeId: 'st1', email: 'a@b.co', name: 'Ann' };
const cookie = (token: string) => `${cookieName('shopper')}=${token}`;
const req = (c = '') => new Request('http://localhost/api/shopper/session', { headers: { Cookie: c } });
const TOKEN = 'c'.repeat(64);

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
});

test('a created session stores only the token hash and lasts 30 days', async () => {
  (prisma.shopperSession.create as jest.Mock).mockImplementation(({ data }) => data);
  const before = Date.now();
  const { token, expiresAt } = await createShopperSession('acc1');
  const data = (prisma.shopperSession.create as jest.Mock).mock.calls[0][0].data;
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(data).toEqual({ tokenHash: tokenHash(token), accountId: 'acc1', expiresAt });
  expect(JSON.stringify(data)).not.toContain(token);
  expect(expiresAt.getTime() - before).toBeGreaterThanOrEqual(SHOPPER_SESSION_SECONDS * 1000 - 50);
});

test('getShopperSession returns the account for a valid cookie and asks only for unexpired rows', async () => {
  (prisma.shopperSession.findFirst as jest.Mock).mockResolvedValue({ tokenHash: tokenHash(TOKEN), accountId: 'acc1', account });
  const found = await getShopperSession(req(cookie(TOKEN)));
  expect(found).toEqual({ accountId: 'acc1', account });
  const where = (prisma.shopperSession.findFirst as jest.Mock).mock.calls[0][0].where;
  expect(where.tokenHash).toBe(tokenHash(TOKEN));
  expect(where.expiresAt.gt).toBeInstanceOf(Date);
});

test.each([
  ['no cookie', ''],
  ['a malformed token', cookie('short')],
  ['the owner cookie only', `sorocart-session=${TOKEN}`],
])('getShopperSession returns null for %s without touching the database', async (_n, c) => {
  expect(await getShopperSession(req(c))).toBeNull();
  expect(prisma.shopperSession.findFirst).not.toHaveBeenCalled();
});

test('getShopperSession returns null for an unknown or expired session', async () => {
  (prisma.shopperSession.findFirst as jest.Mock).mockResolvedValue(null);
  expect(await getShopperSession(req(cookie(TOKEN)))).toBeNull();
});

test('deleteShopperSession removes the row for the cookie token', async () => {
  (prisma.shopperSession.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
  await deleteShopperSession(req(cookie(TOKEN)));
  expect(prisma.shopperSession.deleteMany).toHaveBeenCalledWith({ where: { tokenHash: tokenHash(TOKEN) } });
  await deleteShopperSession(req(''));
  expect(prisma.shopperSession.deleteMany).toHaveBeenCalledTimes(1);
});

test('shopper and owner cookies have different names', () => {
  expect(cookieName('shopper')).not.toBe(cookieName('session'));
  expect(cookieName('oauth')).not.toBe(cookieName('challenge'));
});
