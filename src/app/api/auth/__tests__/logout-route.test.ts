/** @jest-environment node */
import { POST as logout } from '@/app/api/auth/logout/route';
import { cookieName, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  ownerSession: { deleteMany: jest.fn() },
  oAuthState: { deleteMany: jest.fn() },
} }));

const ORIGIN = 'http://localhost:3000';
const SESSION = 'd'.repeat(64);
const BROWSER = 'c'.repeat(64);
const post = (cookies: string) => new Request(`${ORIGIN}/api/auth/logout`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookies } });
const cookie = (res: Response, kind: 'session' | 'oauth') =>
  res.headers.getSetCookie().find((line) => line.startsWith(`${cookieName(kind)}=`));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
});

test('sign-out cancels a pending Google link started in this browser and clears the oauth cookie', async () => {
  const res = await logout(post(`${cookieName('session')}=${SESSION}; ${cookieName('oauth')}=${BROWSER}`));
  expect(res.status).toBe(200);
  expect(prisma.ownerSession.deleteMany).toHaveBeenCalledWith({ where: { tokenHash: tokenHash(SESSION) } });
  // Only this browser's owner link: a shopper's or another browser's state is left alone.
  expect(prisma.oAuthState.deleteMany).toHaveBeenCalledWith({ where: { kind: 'OWNER_LINK', browserHash: tokenHash(BROWSER) } });
  expect(cookie(res, 'session')).toMatch(/Max-Age=0/);
  expect(cookie(res, 'oauth')).toMatch(/Max-Age=0/);
});

test('without an oauth cookie no state is touched, and the oauth cookie is still cleared', async () => {
  const res = await logout(post(`${cookieName('session')}=${SESSION}`));
  expect(res.status).toBe(200);
  expect(prisma.oAuthState.deleteMany).not.toHaveBeenCalled();
  expect(cookie(res, 'oauth')).toMatch(/Max-Age=0/);
});
