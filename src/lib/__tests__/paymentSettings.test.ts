/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { getPaymentSettings, setHoldPayments, setPaymentAddress } from '@/lib/paymentSettings';

jest.mock('@/lib/db/prisma', () => ({ prisma: { store: { findUnique: jest.fn(), update: jest.fn() } } }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchAccountStatus: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const CUSTOM = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  (prisma.store.findUnique as jest.Mock).mockResolvedValue(null);
  (prisma.store.update as jest.Mock).mockResolvedValue({});
  (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: true });
});

describe('getPaymentSettings', () => {
  test('a wallet with no store (null) gets its wallet as the default address without a store read', async () => {
    expect(await getPaymentSettings(null, OWNER)).toEqual({ address: OWNER, isDefault: true, warnings: [], holdPayments: false, holdingAvailable: false });
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });
  test('an account without a wallet and no saved address has no address and asks the network nothing', async () => {
    expect(await getPaymentSettings('s1', null)).toEqual({ address: null, isDefault: true, warnings: [], holdPayments: false, holdingAvailable: false });
    expect(fetchAccountStatus).not.toHaveBeenCalled();
  });
  test('an account without a wallet still gets its saved address', async () => {
    (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM });
    expect(await getPaymentSettings('s1', null)).toMatchObject({ address: CUSTOM, isDefault: false });
  });
  test('a new owner gets their sign-in wallet as the default address and no warnings', async () => {
    expect(await getPaymentSettings('s1', OWNER)).toEqual({ address: OWNER, isDefault: true, warnings: [], holdPayments: false, holdingAvailable: false });
    expect(fetchAccountStatus).toHaveBeenCalledWith(OWNER);
  });
  test("a saved address is returned and is not the default; only the given store's row is read", async () => {
    (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM });
    expect(await getPaymentSettings('s1', OWNER)).toMatchObject({ address: CUSTOM, isDefault: false });
    expect(prisma.store.findUnique).toHaveBeenCalledWith({ where: { id: 's1' }, select: { paymentAddress: true, holdPayments: true } });
    expect(fetchAccountStatus).toHaveBeenCalledWith(CUSTOM);
  });
  test('warns when the account does not exist yet', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: false, usdcTrustline: null });
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual(['This account does not exist on the network yet. Fund it before taking payments.']);
  });
  test('warns when there is no USDC trustline, but not when it is unknown', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: false });
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual(['This account has no USDC trustline, so it cannot receive USDC.']);
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: null });
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual([]);
  });
  test('Horizon failing adds no warnings and never errors', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue(null);
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual([]);
    (fetchAccountStatus as jest.Mock).mockRejectedValue(new Error('down'));
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual([]);
  });
  test('asks Horizon nothing when payments are disabled', async () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'mainnet';
    expect((await getPaymentSettings('s1', OWNER)).warnings).toEqual([]);
    expect(fetchAccountStatus).not.toHaveBeenCalled();
  });
});

describe('setPaymentAddress', () => {
  test('saves a valid address (trimmed) on the given store', async () => {
    expect(await setPaymentAddress('s1', OWNER, `  ${CUSTOM}  `)).toEqual({ address: CUSTOM, isDefault: false });
    expect(prisma.store.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { paymentAddress: CUSTOM } });
  });
  test.each([[null], [''], ['   ']])('%p resets to the owner wallet', async (value) => {
    expect(await setPaymentAddress('s1', OWNER, value)).toEqual({ address: OWNER, isDefault: true });
    expect(prisma.store.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { paymentAddress: null } });
  });
  test.each([
    ['not-a-key'], [CUSTOM.toLowerCase()], [Keypair.random().secret()], [`${CUSTOM}X`], [CUSTOM.slice(1)], [42], [{}], [`G${'A'.repeat(55)}`],
  ])('rejects %p without writing and without echoing it', async (value) => {
    const error = await setPaymentAddress('s1', OWNER, value).catch((e) => e);
    expect(error).toMatchObject({ status: 400, message: 'Enter a valid Stellar address (it starts with G).' });
    expect(String(error.message)).not.toContain(String(value));
    expect(prisma.store.update).not.toHaveBeenCalled();
  });
});

describe('setHoldPayments', () => {
  const settings = { TRUSTLESS_WORK_API_KEY: 'k', ESCROW_SIGNER_SECRET: Keypair.random().secret() };
  afterEach(() => { for (const name of Object.keys(settings)) delete process.env[name]; });
  test('turns holding on and off for the given store', async () => {
    Object.assign(process.env, settings);
    expect(await setHoldPayments('s1', true)).toEqual({ holdPayments: true });
    expect(prisma.store.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { holdPayments: true } });
    expect((await getPaymentSettings('s1', OWNER)).holdingAvailable).toBe(true);
  });
  test('cannot be turned on without the service, but can be turned off', async () => {
    await expect(setHoldPayments('s1', true)).rejects.toMatchObject({ status: 409 });
    expect(prisma.store.update).not.toHaveBeenCalled();
    expect(await setHoldPayments('s1', false)).toEqual({ holdPayments: false });
  });
  test('takes only true or false', async () => {
    await expect(setHoldPayments('s1', 'yes')).rejects.toMatchObject({ status: 400 });
  });
});
