/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { getPaymentSettings, setPaymentAddress } from '@/lib/paymentSettings';

jest.mock('@/lib/db/prisma', () => ({ prisma: { store: { findFirst: jest.fn(), upsert: jest.fn() }, user: { upsert: jest.fn() } } }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchAccountStatus: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const CUSTOM = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.user.upsert as jest.Mock).mockResolvedValue({ id: 'u1' });
  (prisma.store.upsert as jest.Mock).mockResolvedValue({});
  (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: true });
});

describe('getPaymentSettings', () => {
  test('a new owner gets their sign-in wallet as the default address and no warnings', async () => {
    expect(await getPaymentSettings(OWNER)).toEqual({ address: OWNER, isDefault: true, warnings: [] });
    expect(fetchAccountStatus).toHaveBeenCalledWith(OWNER);
  });
  test('a saved address is returned and is not the default', async () => {
    (prisma.store.findFirst as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM });
    expect(await getPaymentSettings(OWNER)).toMatchObject({ address: CUSTOM, isDefault: false });
    expect(fetchAccountStatus).toHaveBeenCalledWith(CUSTOM);
  });
  test('warns when the account does not exist yet', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: false, usdcTrustline: null });
    expect((await getPaymentSettings(OWNER)).warnings).toEqual(['This account does not exist on the network yet. Fund it before taking payments.']);
  });
  test('warns when there is no USDC trustline, but not when it is unknown', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: false });
    expect((await getPaymentSettings(OWNER)).warnings).toEqual(['This account has no USDC trustline, so it cannot receive USDC.']);
    (fetchAccountStatus as jest.Mock).mockResolvedValue({ exists: true, usdcTrustline: null });
    expect((await getPaymentSettings(OWNER)).warnings).toEqual([]);
  });
  test('Horizon failing adds no warnings and never errors', async () => {
    (fetchAccountStatus as jest.Mock).mockResolvedValue(null);
    expect((await getPaymentSettings(OWNER)).warnings).toEqual([]);
    (fetchAccountStatus as jest.Mock).mockRejectedValue(new Error('down'));
    expect((await getPaymentSettings(OWNER)).warnings).toEqual([]);
  });
  test('asks Horizon nothing when payments are disabled', async () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'mainnet';
    expect((await getPaymentSettings(OWNER)).warnings).toEqual([]);
    expect(fetchAccountStatus).not.toHaveBeenCalled();
  });
});

describe('setPaymentAddress', () => {
  test('saves a valid address (trimmed), creating the store when needed', async () => {
    expect(await setPaymentAddress(OWNER, `  ${CUSTOM}  `)).toEqual({ address: CUSTOM, isDefault: false });
    expect(prisma.user.upsert).toHaveBeenCalledWith({ where: { publicKey: OWNER }, update: {}, create: { publicKey: OWNER } });
    expect(prisma.store.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' }, update: { paymentAddress: CUSTOM } }));
  });
  test.each([[null], [''], ['   ']])('%p resets to the owner wallet', async (value) => {
    expect(await setPaymentAddress(OWNER, value)).toEqual({ address: OWNER, isDefault: true });
    expect(prisma.store.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { paymentAddress: null } }));
  });
  test.each([
    ['not-a-key'], [CUSTOM.toLowerCase()], [Keypair.random().secret()], [`${CUSTOM}X`], [CUSTOM.slice(1)], [42], [{}], [`G${'A'.repeat(55)}`],
  ])('rejects %p without writing and without echoing it', async (value) => {
    const error = await setPaymentAddress(OWNER, value).catch((e) => e);
    expect(error).toMatchObject({ status: 400, message: 'Enter a valid Stellar address (it starts with G).' });
    expect(String(error.message)).not.toContain(String(value));
    expect(prisma.store.upsert).not.toHaveBeenCalled();
  });
});
