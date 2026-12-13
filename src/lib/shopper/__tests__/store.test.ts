/** @jest-environment node */
import { publishedStoreId, publishedStoreRef } from '@/lib/shopper/store';
import { createFakeShopperDb, WALLET_A, WALLET_D } from '@/lib/shopper/__tests__/fakeShopperDb';

jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(() => {
  (globalThis as any).__fakeShopperDb = createFakeShopperDb(); // eslint-disable-line @typescript-eslint/no-explicit-any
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
