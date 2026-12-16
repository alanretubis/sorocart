/** @jest-environment node */
import { GET as start } from '@/app/api/auth/google/start/route';
import { GET as callback } from '@/app/api/auth/google/callback/route';
import { completeOwnerGoogle, OwnerGoogleFailure, startOwnerGoogle } from '@/lib/auth/ownerGoogle';
import { cookieName, SESSION_SECONDS, tokenHash } from '@/lib/auth/session';

jest.mock('@/lib/auth/ownerGoogle', () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  class OwnerGoogleFailure extends ApiError {
    constructor(public readonly returnPath = '/?signin=failed', status = 400, message = 'Google sign-in failed') { super(status, message); }
  }
  return { OwnerGoogleFailure, startOwnerGoogle: jest.fn(), completeOwnerGoogle: jest.fn() };
});
const ownerSessions = new Map<string, { userId: string }>();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    ownerSession: {
      findFirst: async ({ where }: { where: { tokenHash: string } }) => {
        const row = ownerSessions.get(where.tokenHash);
        return row ? { userId: row.userId, method: 'WALLET', expiresAt: new Date(Date.now() + 60_000), user: { publicKey: 'GABC', email: null } } : null;
      },
    },
  },
}));

const ORIGIN = 'http://localhost:3000';
const BROWSER = 'c'.repeat(64);
const SESSION = 'd'.repeat(64);
const SHOPPER = 'e'.repeat(64);
const m = (fn: unknown) => fn as jest.Mock;
const get = (path: string, cookies: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  headers: { Cookie: Object.entries(cookies).map(([k, v]) => `${cookieName(k as 'session')}=${v}`).join('; ') },
});
const cookie = (res: Response, kind: 'session' | 'oauth') =>
  res.headers.getSetCookie().find((line) => line.startsWith(`${cookieName(kind)}=`));

beforeEach(() => {
  jest.resetAllMocks();
  ownerSessions.clear();
  process.env.NEXTAUTH_URL = ORIGIN;
  m(startOwnerGoogle).mockResolvedValue({ authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1', browserToken: BROWSER });
});

describe('GET /api/auth/google/start', () => {
  test('sign-in redirects to Google and sets a lax HttpOnly oauth cookie for 10 minutes', async () => {
    const res = await start(get('/api/auth/google/start?purpose=sign-in'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    expect(startOwnerGoogle).toHaveBeenCalledWith('sign-in', undefined);
    const line = cookie(res, 'oauth')!;
    expect(line).toContain(`${cookieName('oauth')}=${BROWSER}`);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=lax/i);
    expect(line).toMatch(/Max-Age=600/);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
  test('a sign-in from the admin page starts as one, and a failed start returns there', async () => {
    const res = await start(get('/api/auth/google/start?purpose=admin'));
    expect(res.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    expect(startOwnerGoogle).toHaveBeenCalledWith('admin', undefined);
    m(startOwnerGoogle).mockRejectedValue(new Error('boom'));
    expect((await start(get('/api/auth/google/start?purpose=admin'))).headers.get('location')).toBe(`${ORIGIN}/admin?signin=failed`);
  });
  test('link passes the signed-in account', async () => {
    ownerSessions.set(tokenHash(SESSION), { userId: 'user-1' });
    const res = await start(get('/api/auth/google/start?purpose=link&account=user-1', { session: SESSION }));
    expect(res.status).toBe(302);
    expect(startOwnerGoogle).toHaveBeenCalledWith('link', 'user-1');
  });
  test.each([['another account', '&account=user-2'], ['no account', ''], ['an empty account', '&account='], ['two accounts', '&account=user-2&account=user-1']])('link naming %s than the session\'s never starts, and says so', async (_name, query) => {
    ownerSessions.set(tokenHash(SESSION), { userId: 'user-1' });
    const res = await start(get(`/api/auth/google/start?purpose=link${query}`, { session: SESSION }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?account=changed`);
    expect(startOwnerGoogle).not.toHaveBeenCalled();
    expect(cookie(res, 'oauth')).toBeUndefined();
  });
  test('sign-in ignores an account in the link', async () => {
    ownerSessions.set(tokenHash(SESSION), { userId: 'user-1' });
    await start(get('/api/auth/google/start?purpose=sign-in&account=user-2', { session: SESSION }));
    expect(startOwnerGoogle).toHaveBeenCalledWith('sign-in', undefined);
  });
  test('link without an owner session (a shopper cookie is not one) never starts', async () => {
    const res = await start(get('/api/auth/google/start?purpose=link&account=user-1', { shopper: SHOPPER }));
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location')!).pathname + new URL(res.headers.get('location')!).search).toBe('/?signin=failed');
    expect(startOwnerGoogle).not.toHaveBeenCalled();
    expect(cookie(res, 'oauth')).toBeUndefined();
  });
  test('a missing or unknown purpose, or a start failure, redirects to /?signin=failed', async () => {
    for (const path of ['/api/auth/google/start', '/api/auth/google/start?purpose=other']) {
      const res = await start(get(path));
      expect(res.headers.get('location')).toBe(`${ORIGIN}/?signin=failed`);
    }
    expect(startOwnerGoogle).not.toHaveBeenCalled();
    const { ApiError } = jest.requireActual('@/lib/auth/http');
    m(startOwnerGoogle).mockRejectedValue(new ApiError(503, 'not set up'));
    const res = await start(get('/api/auth/google/start?purpose=sign-in'));
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?signin=failed`);
  });
});

describe('GET /api/auth/google/callback', () => {
  const url = '/api/auth/google/callback?code=abc&state=st';
  test('sign-in sets a lax 12-hour owner session, clears the oauth cookie and redirects to /', async () => {
    m(completeOwnerGoogle).mockResolvedValue({ sessionToken: SESSION, returnPath: '/' });
    const res = await callback(get(url, { oauth: BROWSER }));
    expect(completeOwnerGoogle).toHaveBeenCalledWith({ code: 'abc', state: 'st', error: null }, BROWSER);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`);
    const session = cookie(res, 'session')!;
    expect(session).toContain(`${cookieName('session')}=${SESSION}`);
    expect(session).toMatch(/SameSite=lax/i);
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(new RegExp(`Max-Age=${SESSION_SECONDS}`));
    expect(cookie(res, 'oauth')).toMatch(/Max-Age=0/);
  });
  test('a link sets no session and redirects to /?account=linked', async () => {
    m(completeOwnerGoogle).mockResolvedValue({ returnPath: '/?account=linked' });
    const res = await callback(get(url, { oauth: BROWSER }));
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?account=linked`);
    expect(cookie(res, 'session')).toBeUndefined();
    expect(cookie(res, 'oauth')).toMatch(/Max-Age=0/);
  });
  test('a failure redirects to its return path with no session', async () => {
    m(completeOwnerGoogle).mockRejectedValue(new OwnerGoogleFailure('/?account=email-mismatch'));
    let res = await callback(get(url, { oauth: BROWSER }));
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?account=email-mismatch`);
    expect(cookie(res, 'session')).toBeUndefined();
    m(completeOwnerGoogle).mockRejectedValue(new Error('boom'));
    res = await callback(get(url));
    expect(completeOwnerGoogle).toHaveBeenLastCalledWith({ code: 'abc', state: 'st', error: null }, null);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?signin=failed`);
    expect(cookie(res, 'session')).toBeUndefined();
    expect(cookie(res, 'oauth')).toMatch(/Max-Age=0/);
  });
});
