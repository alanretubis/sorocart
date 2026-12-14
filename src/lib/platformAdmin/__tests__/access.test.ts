/** @jest-environment node */
jest.mock('@/lib/db/prisma', () => ({ prisma: { platformAdmin: { findUnique: jest.fn() } } }));
jest.mock('@/lib/auth/session', () => ({ getOwner: jest.fn(), requireOrigin: jest.fn() }));

const TABLE_WALLET = 'GTABLEADMIN';
const LEGACY_WALLET = 'GLEGACYADMIN';
const OTHER_WALLET = 'GSOMEONEELSE';
const get = () => new Request('http://localhost/api/admin');

// The deprecation warning is once per process, so each test loads a fresh module registry.
// ApiError and the mocks are taken from that same registry so instanceof and mock wiring match.
async function loadAccess() {
  let loaded!: {
    access: typeof import('../access');
    ApiError: typeof import('@/lib/auth/http').ApiError;
    session: jest.Mock;
    findAdmin: jest.Mock;
  };
  await jest.isolateModulesAsync(async () => {
    const access = await import('../access');
    const { ApiError } = await import('@/lib/auth/http');
    const { getOwner } = await import('@/lib/auth/session');
    const { prisma } = await import('@/lib/db/prisma');
    const findAdmin = prisma.platformAdmin.findUnique as unknown as jest.Mock;
    findAdmin.mockImplementation(({ where }: { where: { wallet: string } }) =>
      Promise.resolve(where.wallet === TABLE_WALLET ? { wallet: TABLE_WALLET } : null));
    loaded = { access, ApiError, session: getOwner as jest.Mock, findAdmin };
  });
  return loaded;
}

async function refusal(ApiError: typeof import('@/lib/auth/http').ApiError, call: Promise<unknown>) {
  const error = await call.then(() => undefined, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(ApiError);
  return error as InstanceType<typeof ApiError>;
}

let warn: jest.SpyInstance;

beforeEach(() => {
  delete process.env.PLATFORM_ADMIN_WALLETS;
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
  delete process.env.PLATFORM_ADMIN_WALLETS;
});

test('admits a wallet in the PlatformAdmin table', async () => {
  const { access: { requirePlatformAdmin }, session, findAdmin } = await loadAccess();
  session.mockResolvedValue({ userId: 'acct', wallet: TABLE_WALLET, email: null, method: 'WALLET' });
  await expect(requirePlatformAdmin(get())).resolves.toBe(TABLE_WALLET);
  expect(findAdmin).toHaveBeenCalledWith(expect.objectContaining({ where: { wallet: TABLE_WALLET } }));
  expect(warn).not.toHaveBeenCalled();
});

test('admits a legacy PLATFORM_ADMIN_WALLETS wallet and warns once', async () => {
  const { access: { requirePlatformAdmin }, session, findAdmin } = await loadAccess();
  process.env.PLATFORM_ADMIN_WALLETS = ` ${LEGACY_WALLET} , GANOTHER`;
  session.mockResolvedValue({ userId: 'acct', wallet: LEGACY_WALLET, email: null, method: 'WALLET' });
  await expect(requirePlatformAdmin(get())).resolves.toBe(LEGACY_WALLET);
  await expect(requirePlatformAdmin(get())).resolves.toBe(LEGACY_WALLET);
  expect(findAdmin).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toEqual(expect.stringContaining('PLATFORM_ADMIN_WALLETS is deprecated'));
  expect(warn.mock.calls[0][0]).toEqual(expect.stringContaining('npm run admin:add'));
});

test('refuses a wallet in neither', async () => {
  const { access: { requirePlatformAdmin }, ApiError, session } = await loadAccess();
  process.env.PLATFORM_ADMIN_WALLETS = LEGACY_WALLET;
  session.mockResolvedValue({ userId: 'acct', wallet: OTHER_WALLET, email: null, method: 'WALLET' });
  const error = await refusal(ApiError, requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(error.message).toBe('This wallet does not have platform admin access.');
  expect(warn).not.toHaveBeenCalled();
});

test('refuses without a session', async () => {
  const { access: { requirePlatformAdmin }, ApiError, session, findAdmin } = await loadAccess();
  session.mockResolvedValue(null);
  const error = await refusal(ApiError, requirePlatformAdmin(get()));
  expect(error.status).toBe(401);
  expect(error.message).toBe('Verify your wallet to continue.');
  expect(findAdmin).not.toHaveBeenCalled();
});

test('ignores blank entries in the legacy setting', async () => {
  const { access: { requirePlatformAdmin, isPlatformAdmin }, ApiError, session } = await loadAccess();
  process.env.PLATFORM_ADMIN_WALLETS = ' , ';
  session.mockResolvedValue({ userId: 'acct', wallet: OTHER_WALLET, email: null, method: 'WALLET' });
  const error = await refusal(ApiError, requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  await expect(isPlatformAdmin('')).resolves.toBe(false);
  expect(warn).not.toHaveBeenCalled();
});

test('fails closed when the table lookup fails, even for a legacy wallet', async () => {
  const { access: { requirePlatformAdmin }, session, findAdmin } = await loadAccess();
  process.env.PLATFORM_ADMIN_WALLETS = LEGACY_WALLET;
  session.mockResolvedValue({ userId: 'acct', wallet: LEGACY_WALLET, email: null, method: 'WALLET' });
  const failure = new Error('db down');
  findAdmin.mockRejectedValue(failure);
  await expect(requirePlatformAdmin(get())).rejects.toBe(failure);
  expect(warn).not.toHaveBeenCalled();
});

test('admits a wallet in both the table and the legacy setting without warning', async () => {
  const { access: { requirePlatformAdmin }, session } = await loadAccess();
  process.env.PLATFORM_ADMIN_WALLETS = TABLE_WALLET;
  session.mockResolvedValue({ userId: 'acct', wallet: TABLE_WALLET, email: null, method: 'WALLET' });
  await expect(requirePlatformAdmin(get())).resolves.toBe(TABLE_WALLET);
  expect(warn).not.toHaveBeenCalled();
});

test('refuses an account without a wallet with 403, without asking the table', async () => {
  const { access: { requirePlatformAdmin }, ApiError, session, findAdmin } = await loadAccess();
  session.mockResolvedValue({ userId: 'acct', wallet: null, email: 'admin@example.com', method: 'EMAIL' });
  const error = await refusal(ApiError, requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(findAdmin).not.toHaveBeenCalled();
});

test.each(['EMAIL', 'GOOGLE'])('refuses a %s session on an account linked to an admin wallet with 403', async (method) => {
  const { access: { requirePlatformAdmin }, ApiError, session, findAdmin } = await loadAccess();
  session.mockResolvedValue({ userId: 'acct', wallet: TABLE_WALLET, email: 'admin@example.com', method });
  const error = await refusal(ApiError, requirePlatformAdmin(get()));
  expect(error.status).toBe(403);
  expect(error.message).toBe('This wallet does not have platform admin access.');
  expect(findAdmin).not.toHaveBeenCalled();
});

test('admits a WALLET session on the same admin-wallet account', async () => {
  const { access: { requirePlatformAdmin }, session } = await loadAccess();
  session.mockResolvedValue({ userId: 'acct', wallet: TABLE_WALLET, email: 'admin@example.com', method: 'WALLET' });
  await expect(requirePlatformAdmin(get())).resolves.toBe(TABLE_WALLET);
});
