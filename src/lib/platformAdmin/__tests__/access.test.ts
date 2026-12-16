/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { getOwner, readCookie, requireOrigin, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { isPlatformAdmin, requirePlatformAdmin } from '../access';

jest.mock('@/lib/db/prisma', () => ({ prisma: { platformAdmin: { findUnique: jest.fn() }, adminBrowser: { findFirst: jest.fn() } } }));
jest.mock('@/lib/auth/session', () => ({
  ...jest.requireActual('@/lib/auth/session'), getOwner: jest.fn(), requireOrigin: jest.fn(), readCookie: jest.fn(),
}));

const ADMIN_ID = 'admin-account';
const OTHER_ID = 'other-account';
const ADMIN_EMAIL = 'admin@example.com';
const session = getOwner as jest.Mock;
const findAdmin = prisma.platformAdmin.findUnique as unknown as jest.Mock;
const BROWSER = 'b'.repeat(64);
const CONFIRMED_AT = new Date('2026-12-01T00:00:00Z');
// The one confirmed browser: BROWSER, confirmed by the admin account, until `expiresAt`.
let browserExpiresAt: Date;
const get = () => new Request('http://localhost/api/admin');
const post = () => new Request('http://localhost/api/admin', { method: 'POST' });
const owner = (userId: string, method: string, extra: Record<string, unknown> = {}) => ({
  userId, wallet: 'GADMINWALLET', email: ADMIN_EMAIL, method, expiresAt: new Date(Date.now() + 60_000), ...extra,
});

async function refusal(call: Promise<unknown>) {
  const error = await call.then(() => undefined, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.PLATFORM_ADMIN_WALLETS;
  findAdmin.mockImplementation(({ where }: { where: { userId: string } }) =>
    Promise.resolve(where.userId === ADMIN_ID ? { userId: ADMIN_ID } : null));
  browserExpiresAt = new Date(Date.now() + 60_000);
  (readCookie as jest.Mock).mockImplementation((_request: Request, kind: string) => (kind === 'admin-browser' ? BROWSER : null));
  (prisma.adminBrowser.findFirst as unknown as jest.Mock).mockImplementation(({ where }: { where: { tokenHash: string; userId: string; expiresAt: { gt: Date } } }) =>
    Promise.resolve(where.tokenHash === tokenHash(BROWSER) && where.userId === ADMIN_ID && browserExpiresAt > where.expiresAt.gt ? { confirmedAt: CONFIRMED_AT } : null));
});

afterEach(() => {
  delete process.env.PLATFORM_ADMIN_WALLETS;
});

test.each(['EMAIL', 'GOOGLE'])('admits a %s session on an admin account in a browser confirmed by code', async (method) => {
  session.mockResolvedValue(owner(ADMIN_ID, method));
  await expect(requirePlatformAdmin(get())).resolves.toEqual({ userId: ADMIN_ID, wallet: 'GADMINWALLET', email: ADMIN_EMAIL, method, codeAt: CONFIRMED_AT });
  expect(findAdmin).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: ADMIN_ID } }));
});

test.each([
  ['has no confirmed-browser cookie', () => { (readCookie as jest.Mock).mockReturnValue(null); }],
  ['has an unknown confirmed-browser cookie', () => { (readCookie as jest.Mock).mockReturnValue('0'.repeat(64)); }],
  ['was confirmed too long ago', () => { browserExpiresAt = new Date(Date.now() - 1); }],
])('asks an admin for a code when the browser %s', async (_name, arrange) => {
  arrange();
  for (const method of ['EMAIL', 'GOOGLE']) {
    session.mockResolvedValue(owner(ADMIN_ID, method));
    const error = await refusal(requirePlatformAdmin(get()));
    expect(error.status).toBe(403);
    expect(error.code).toBe('admin_code_required');
  }
});

test("a browser confirmed by one admin does not count for another admin's session", async () => {
  findAdmin.mockResolvedValue({ userId: OTHER_ID });
  session.mockResolvedValue(owner(OTHER_ID, 'GOOGLE'));
  expect((await refusal(requirePlatformAdmin(get()))).code).toBe('admin_code_required');
});

test('refuses a WALLET session on an admin account, even in a confirmed browser, without asking the table', async () => {
  session.mockResolvedValue(owner(ADMIN_ID, 'WALLET'));
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(error.message).toBe('This account does not have platform admin access.');
  expect(findAdmin).not.toHaveBeenCalled();
});

test('refuses an account not in PlatformAdmin, and does not offer it a code', async () => {
  session.mockResolvedValue(owner(OTHER_ID, 'EMAIL', { email: 'someone@example.com' }));
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(error.code).toBeUndefined();
  expect(error.message).toBe('This account does not have platform admin access.');
});

test('refuses an EMAIL session on an admin account that somehow has no email', async () => {
  session.mockResolvedValue(owner(ADMIN_ID, 'EMAIL', { email: null }));
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
});

test('refuses without a session', async () => {
  session.mockResolvedValue(null);
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(401);
  expect(error.message).toBe('Sign in to continue.');
  expect(findAdmin).not.toHaveBeenCalled();
});

test('ignores PLATFORM_ADMIN_WALLETS entirely', async () => {
  process.env.PLATFORM_ADMIN_WALLETS = 'GADMINWALLET';
  for (const method of ['WALLET', 'EMAIL']) {
    session.mockResolvedValue(owner(OTHER_ID, method));
    const error = await refusal(requirePlatformAdmin(get()));
    expect(error.status).toBe(403);
  }
  await expect(isPlatformAdmin(OTHER_ID)).resolves.toBe(false);
});

test('checks the origin of a write before the session', async () => {
  (requireOrigin as jest.Mock).mockImplementation(() => { throw new ApiError(403, 'Invalid request origin.'); });
  const error = await refusal(requirePlatformAdmin(post()));
  expect(error.message).toBe('Invalid request origin.');
  expect(session).not.toHaveBeenCalled();
});

test('fails closed when the table lookup fails', async () => {
  session.mockResolvedValue(owner(ADMIN_ID, 'EMAIL'));
  const failure = new Error('db down');
  findAdmin.mockRejectedValue(failure);
  await expect(requirePlatformAdmin(get())).rejects.toBe(failure);
});

test('isPlatformAdmin is false for an empty id without asking the table', async () => {
  await expect(isPlatformAdmin('')).resolves.toBe(false);
  expect(findAdmin).not.toHaveBeenCalled();
  await expect(isPlatformAdmin(ADMIN_ID)).resolves.toBe(true);
});
