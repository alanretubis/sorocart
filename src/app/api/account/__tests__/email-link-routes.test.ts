/** @jest-environment node */
import { POST as start } from '@/app/api/account/email/start/route';
import { POST as verify } from '@/app/api/account/email/verify/route';
import { requestOwnerEmailCode, verifyOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { createOwnerSession } from '@/lib/auth/ownerSession';
import { cookieName, requireOwner } from '@/lib/auth/session';

jest.mock('@/lib/auth/ownerEmail', () => ({ OWNER_EMAIL_CODE_SECONDS: 600, requestOwnerEmailCode: jest.fn(), verifyOwnerEmailCode: jest.fn() }));
jest.mock('@/lib/auth/ownerSession', () => ({ createOwnerSession: jest.fn() }));
jest.mock('@/lib/auth/session', () => ({ ...jest.requireActual('@/lib/auth/session'), requireOwner: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const ORIGIN = 'http://localhost:3000';
const BROWSER = 'c'.repeat(64);
const m = (fn: unknown) => fn as jest.Mock;
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  method: 'POST', headers: { Origin: ORIGIN, ...headers }, body: JSON.stringify(body),
});
const cookie = (res: Response, kind: 'session' | 'owner-email-code') =>
  res.headers.getSetCookie().find((line) => line.startsWith(`${cookieName(kind)}=`));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  m(requireOwner).mockResolvedValue({ userId: 'user-1', wallet: 'GWALLET', email: null, method: 'WALLET' });
  m(requestOwnerEmailCode).mockResolvedValue(BROWSER);
  m(verifyOwnerEmailCode).mockResolvedValue({ userId: 'user-1' });
});

test('start sends a link code for the signed-in account and sets the owner-email-code cookie', async () => {
  const res = await start(post('/api/account/email/start', { email: 'owner@example.com' }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(requestOwnerEmailCode).toHaveBeenCalledWith('owner@example.com', 'user-1');
  expect(cookie(res, 'owner-email-code')).toMatch(/Max-Age=600/);
});

test('verify links the email to the signed-in account and never creates or replaces a session', async () => {
  const res = await verify(post('/api/account/email/verify', { code: '12345678' }, { Cookie: `${cookieName('owner-email-code')}=${BROWSER}` }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(verifyOwnerEmailCode).toHaveBeenCalledWith('12345678', BROWSER, 'user-1');
  expect(createOwnerSession).not.toHaveBeenCalled();
  expect(cookie(res, 'session')).toBeUndefined();
  expect(cookie(res, 'owner-email-code')).toMatch(/Max-Age=0/);
});

test('without an owner session both routes answer 401 and send or redeem nothing', async () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  m(requireOwner).mockRejectedValue(new ApiError(401, 'Sign in to continue.'));
  expect((await start(post('/api/account/email/start', { email: 'owner@example.com' }))).status).toBe(401);
  expect((await verify(post('/api/account/email/verify', { code: '12345678' }))).status).toBe(401);
  expect(requestOwnerEmailCode).not.toHaveBeenCalled();
  expect(verifyOwnerEmailCode).not.toHaveBeenCalled();
});

test('a conflict keeps its copy', async () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  m(verifyOwnerEmailCode).mockRejectedValue(new ApiError(409, 'This email is already used by another SoroCart account.'));
  const res = await verify(post('/api/account/email/verify', { code: '12345678' }));
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: 'This email is already used by another SoroCart account.' });
});
