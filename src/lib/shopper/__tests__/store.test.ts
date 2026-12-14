/** @jest-environment node */
import { orderableStoreId, publishedStoreId, publishedStoreRef } from '@/lib/shopper/store';
import { createFakeShopperDb, WALLET_A, WALLET_D, type FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';
import { loadStoreBilling } from '@/lib/billing/status';

jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));
const load = loadStoreBilling as jest.Mock;
let db: FakeShopperDb;

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.E2E_CLOCK;
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
});

const request = (headers: Record<string, string> = {}) => new Request('http://localhost/api/shopper/checkout', { method: 'POST', headers });

describe('orderableStoreId (new orders and cart additions)', () => {
  test('outside REQUIRED it is the published store, after one policy read and no billing load', async () => {
    await expect(orderableStoreId('store-a-two', request())).resolves.toBe('st-a2');
    expect(db.billing.policyReads).toBe(1);
    expect(load).not.toHaveBeenCalled();
  });

  test('under REQUIRED a GRACE store takes orders', async () => {
    db.billing.mode = 'REQUIRED';
    load.mockResolvedValue({ status: 'GRACE', until: null, facts: {} });
    await expect(orderableStoreId('store-a', request())).resolves.toBe('st-a');
  });

  test('under REQUIRED an UNAVAILABLE store is 403 This store is temporarily unavailable.', async () => {
    db.billing.mode = 'REQUIRED';
    load.mockResolvedValue({ status: 'UNAVAILABLE', until: null, facts: {} });
    await expect(orderableStoreId('store-a', request())).rejects.toMatchObject({ status: 403, message: 'This store is temporarily unavailable.' });
  });

  test('an unknown or unpublished store is still the 404, before any billing read', async () => {
    db.billing.mode = 'REQUIRED';
    await expect(orderableStoreId('store-draft', request())).rejects.toMatchObject({ status: 404 });
    expect(db.billing.policyReads).toBe(0);
  });

  test('the check uses the E2E test clock', async () => {
    process.env.E2E_CLOCK = '1';
    db.billing.mode = 'REQUIRED';
    load.mockResolvedValue({ status: 'TRIAL', until: null, facts: {} });
    await orderableStoreId('store-a', request({ 'x-sorocart-test-now': '2031-05-01T00:00:00.000Z' }));
    expect(load).toHaveBeenCalledWith('st-a', new Date('2031-05-01T00:00:00.000Z'), expect.anything());
  });

  test('existing orders, lookups, refunds and issues resolve the store without a billing read', async () => {
    db.billing.mode = 'REQUIRED';
    load.mockResolvedValue({ status: 'UNAVAILABLE', until: null, facts: {} });
    await expect(publishedStoreId('store-a')).resolves.toBe('st-a');
    expect(db.billing.policyReads).toBe(0);
  });
});

test('a handle, an old handle or the owner wallet resolve to a published store', async () => {
  await expect(publishedStoreId('store-a-two')).resolves.toBe('st-a2');
  await expect(publishedStoreId('Store-A')).resolves.toBe('st-a');
  await expect(publishedStoreId('old-store-a')).resolves.toBe('st-a');
  // A wallet is that owner's first store, never a later one.
  await expect(publishedStoreId(WALLET_A)).resolves.toBe('st-a');
  await expect(publishedStoreRef('store-a-two')).resolves.toMatchObject({ id: 'st-a2', handle: 'store-a-two', ownerWallet: WALLET_A });
});

test.each([['store-draft'], [WALLET_D], ['nobody-here'], [''], [null], [42], ['x'.repeat(300)]])('%p is 404 Store not found', async (key) => {
  await expect(publishedStoreId(key)).rejects.toMatchObject({ status: 404, message: 'Store not found' });
});
