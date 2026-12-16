/** @jest-environment node */
import { POST as start } from '@/app/api/auth/email/start/route';
import { POST as verify } from '@/app/api/auth/email/verify/route';
import { createOwnerSession } from '@/lib/auth/ownerSession';
import { requestOwnerEmailCode, verifyOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { confirmAdminBrowser } from '@/lib/platformAdmin/adminBrowser';
import { cookieName, SESSION_SECONDS } from '@/lib/auth/session';

jest.mock('@/lib/auth/ownerEmail', () => ({ OWNER_EMAIL_CODE_SECONDS: 600, requestOwnerEmailCode: jest.fn(), verifyOwnerEmailCode: jest.fn() }));
jest.mock('@/lib/auth/ownerSession', () => ({ createOwnerSession: jest.fn() }));
jest.mock('@/lib/platformAdmin/adminBrowser', () => ({ ADMIN_BROWSER_SECONDS: 2_592_000, confirmAdminBrowser: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const ORIGIN = 'http://localhost:3000';
const BROWSER = 'c'.repeat(64);
const SESSION = 'd'.repeat(64);
const m = (fn: unknown) => fn as jest.Mock;
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  method: 'POST', headers: { Origin: ORIGIN, ...headers }, body: JSON.stringify(body),
});
const cookie = (res: Response, kind: 'session' | 'owner-email-code' | 'admin-browser') =>
  res.headers.getSetCookie().find((line) => line.startsWith(`${cookieName(kind)}=`));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  m(requestOwnerEmailCode).mockResolvedValue(BROWSER);
  m(verifyOwnerEmailCode).mockResolvedValue({ userId: 'user-1' });
  m(confirmAdminBrowser).mockResolvedValue(null);
  m(createOwnerSession).mockResolvedValue({ token: SESSION, expiresAt: new Date() });
});

test('start sends a code for the email and sets a strict HttpOnly owner-email-code cookie for 10 minutes', async () => {
  const res = await start(post('/api/auth/email/start', { email: 'owner@example.com' }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(requestOwnerEmailCode).toHaveBeenCalledWith('owner@example.com');
  const line = cookie(res, 'owner-email-code')!;
  expect(line).toContain(`${cookieName('owner-email-code')}=${BROWSER}`);
  expect(line).toMatch(/HttpOnly/i);
  expect(line).toMatch(/SameSite=strict/i);
  expect(line).toMatch(/Max-Age=600/);
});

test('verify signs in with method EMAIL, sets a strict 12-hour session cookie and clears the owner-email-code cookie', async () => {
  const res = await verify(post('/api/auth/email/verify', { code: '12345678' }, { Cookie: `${cookieName('owner-email-code')}=${BROWSER}` }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(verifyOwnerEmailCode).toHaveBeenCalledWith('12345678', BROWSER);
  expect(createOwnerSession).toHaveBeenCalledWith('user-1', 'EMAIL');
  const session = cookie(res, 'session')!;
  expect(session).toContain(`${cookieName('session')}=${SESSION}`);
  expect(session).toMatch(/SameSite=strict/i);
  expect(session).toMatch(new RegExp(`Max-Age=${SESSION_SECONDS}`));
  expect(cookie(res, 'owner-email-code')).toMatch(/Max-Age=0/);
});

test("an admin's code also confirms the browser, with a strict 30-day HttpOnly cookie", async () => {
  m(confirmAdminBrowser).mockResolvedValue('e'.repeat(64));
  const res = await verify(post('/api/auth/email/verify', { code: '12345678' }, { Cookie: `${cookieName('admin-browser')}=${'f'.repeat(64)}` }));
  expect(res.status).toBe(200);
  expect(confirmAdminBrowser).toHaveBeenCalledWith('user-1', 'f'.repeat(64));
  const line = cookie(res, 'admin-browser')!;
  expect(line).toContain(`=${'e'.repeat(64)}`);
  expect(line).toMatch(/HttpOnly/i);
  expect(line).toMatch(/SameSite=strict/i);
  expect(line).toMatch(/Max-Age=2592000/);
});

test("another owner's code sets no admin browser cookie", async () => {
  const res = await verify(post('/api/auth/email/verify', { code: '12345678' }));
  expect(res.status).toBe(200);
  expect(cookie(res, 'admin-browser')).toBeUndefined();
});

test('verify without the cookie passes null and an invalid code creates no session', async () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  m(verifyOwnerEmailCode).mockRejectedValue(new ApiError(400, 'That code is invalid or expired. Request a new code if needed.'));
  const res = await verify(post('/api/auth/email/verify', { code: '12345678' }));
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'That code is invalid or expired. Request a new code if needed.' });
  expect(verifyOwnerEmailCode).toHaveBeenCalledWith('12345678', null);
  expect(createOwnerSession).not.toHaveBeenCalled();
  expect(confirmAdminBrowser).not.toHaveBeenCalled();
  expect(cookie(res, 'session')).toBeUndefined();
});

test('both routes refuse a foreign Origin', async () => {
  expect((await start(post('/api/auth/email/start', { email: 'owner@example.com' }, { Origin: 'https://evil.example' }))).status).toBe(403);
  expect((await verify(post('/api/auth/email/verify', { code: '12345678' }, { Origin: 'https://evil.example' }))).status).toBe(403);
  expect(requestOwnerEmailCode).not.toHaveBeenCalled();
  expect(verifyOwnerEmailCode).not.toHaveBeenCalled();
});

test("the owner flow neither reads nor clears the shopper's email-code cookie", async () => {
  expect(cookieName('owner-email-code')).not.toBe(cookieName('email-code'));
  const started = await start(post('/api/auth/email/start', { email: 'owner@example.com' }));
  expect(started.headers.getSetCookie().some((line) => line.startsWith(`${cookieName('email-code')}=`))).toBe(false);
  const res = await verify(post('/api/auth/email/verify', { code: '12345678' }, { Cookie: `${cookieName('email-code')}=${BROWSER}` }));
  expect(verifyOwnerEmailCode).toHaveBeenCalledWith('12345678', null);
  expect(res.headers.getSetCookie().some((line) => line.startsWith(`${cookieName('email-code')}=`))).toBe(false);
});
