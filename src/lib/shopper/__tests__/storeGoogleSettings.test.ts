/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { readStoreGoogleSettings, saveStoreGoogleSettings, storeGoogleCredentials } from '@/lib/shopper/storeGoogleSettings';

jest.mock('@/lib/db/prisma', () => ({
  prisma: { store: { findUnique: jest.fn() }, storeGoogleSignIn: { upsert: jest.fn() } },
}));

const store = prisma.store.findUnique as jest.Mock;
const upsert = jest.mocked(prisma.storeGoogleSignIn.upsert);
const credentials = { clientId: 'merchant.apps.googleusercontent.com', clientSecret: 'store-test-secret' };
const original = process.env;

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...original,
    NEXTAUTH_URL: 'http://localhost:3000',
    SHOPPER_GOOGLE_CREDENTIAL_KEY: Buffer.alloc(32, 1).toString('base64'),
    GOOGLE_CLIENT_ID: 'platform-client',
    GOOGLE_CLIENT_SECRET: 'platform-secret',
  };
  store.mockResolvedValue({ id: 'store-a', googleSignIn: null });
  upsert.mockResolvedValue({ storeId: 'store-a', clientId: credentials.clientId, secretCiphertext: 'unused' });
});

afterEach(() => { process.env = original; });

test('stores a sealed secret for one store and returns only the configuration status', async () => {
  const result = await saveStoreGoogleSettings('store-a', credentials);
  expect(store).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'store-a' } }));
  const saved = upsert.mock.calls[0][0].create;
  expect(saved).toMatchObject({ storeId: 'store-a', clientId: credentials.clientId });
  expect(saved.secretCiphertext).toMatch(/^v1\./);
  expect(saved.secretCiphertext).not.toContain(credentials.clientSecret);
  expect(result).not.toHaveProperty('clientSecret');
  const persisted = { clientId: saved.clientId ?? null, secretCiphertext: saved.secretCiphertext ?? null };
  expect(storeGoogleCredentials('store-a', persisted)).toEqual(credentials);
  expect(storeGoogleCredentials('store-b', persisted)).toBeUndefined();
  delete process.env.SHOPPER_GOOGLE_CREDENTIAL_KEY;
  expect(storeGoogleCredentials('store-a', persisted)).toBeUndefined();
});

test('a wallet with no store (null) reads as not configured without a store read', async () => {
  expect(await readStoreGoogleSettings(null)).toMatchObject({ configured: false, enabled: false, clientId: null });
  expect(store).not.toHaveBeenCalled();
});

test('removing the store credentials also turns off its shared fallback', async () => {
  await saveStoreGoogleSettings('store-a', null);
  const saved = upsert.mock.calls[0][0].create;
  expect(saved).toEqual({ storeId: 'store-a', clientId: null, secretCiphertext: null });
  expect(storeGoogleCredentials('store-a', { clientId: null, secretCiphertext: null })).toBeUndefined();
  expect(storeGoogleCredentials('store-b', null)).toEqual({ clientId: 'platform-client', clientSecret: 'platform-secret' });
});
