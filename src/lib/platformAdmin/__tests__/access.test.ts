/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { getOwner, requireOrigin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { isPlatformAdmin, requirePlatformAdmin } from '../access';

jest.mock('@/lib/db/prisma', () => ({ prisma: { platformAdmin: { findUnique: jest.fn() } } }));
jest.mock('@/lib/auth/session', () => ({ getOwner: jest.fn(), requireOrigin: jest.fn() }));

const ADMIN_ID = 'admin-account';
const OTHER_ID = 'other-account';
const ADMIN_EMAIL = 'admin@example.com';
const session = getOwner as jest.Mock;
const findAdmin = prisma.platformAdmin.findUnique as unknown as jest.Mock;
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
});

afterEach(() => {
  delete process.env.PLATFORM_ADMIN_WALLETS;
});

test('admits an EMAIL session on an account in PlatformAdmin and returns the owner', async () => {
  session.mockResolvedValue(owner(ADMIN_ID, 'EMAIL'));
  await expect(requirePlatformAdmin(get())).resolves.toEqual({ userId: ADMIN_ID, wallet: 'GADMINWALLET', email: ADMIN_EMAIL, method: 'EMAIL' });
  expect(findAdmin).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: ADMIN_ID } }));
});

test.each(['GOOGLE', 'WALLET'])('refuses a %s session on an admin account with 403, without asking the table', async (method) => {
  session.mockResolvedValue(owner(ADMIN_ID, method));
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(error.message).toBe('This account does not have platform admin access.');
  expect(findAdmin).not.toHaveBeenCalled();
});

test('refuses an EMAIL session on an account not in PlatformAdmin', async () => {
  session.mockResolvedValue(owner(OTHER_ID, 'EMAIL', { email: 'someone@example.com' }));
  const error = await refusal(requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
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
