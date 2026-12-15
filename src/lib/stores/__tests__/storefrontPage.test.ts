/** @jest-environment node */
import { permanentRedirect } from 'next/navigation';
import { firstStoreOfWallet, storeByHandle } from '@/lib/stores/queries';
import { storefrontStore } from '@/lib/stores/storefrontPage';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => { throw new Error('NOT_FOUND'); }),
  permanentRedirect: jest.fn((url: string) => { throw new Error(`REDIRECT ${url}`); }),
}));
jest.mock('@/lib/stores/queries', () => ({ ...jest.requireActual('@/lib/stores/queries'), storeByHandle: jest.fn(), firstStoreOfWallet: jest.fn() }));

const cedar = { id: 's1', handle: 'cedar-goods', name: 'Cedar', ownerId: 'acct-1', ownerWallet: 'GOWNER', createdAt: new Date() };

beforeEach(() => jest.clearAllMocks());

test('a current handle gives the store to show', async () => {
  jest.mocked(storeByHandle).mockResolvedValue({ store: cedar });
  await expect(storefrontStore('cedar-goods', 'about')).resolves.toEqual({ id: 's1', ownerId: 'acct-1', store: { handle: 'cedar-goods', ownerWallet: 'GOWNER' } });
  expect(permanentRedirect).not.toHaveBeenCalled();
});

test('an unknown handle is the 404 page', async () => {
  jest.mocked(storeByHandle).mockResolvedValue(null);
  await expect(storefrontStore('unknown-handle', '')).rejects.toThrow('NOT_FOUND');
});

test('an old handle is a permanent redirect to the current one with the sub-path and query', async () => {
  jest.mocked(storeByHandle).mockResolvedValue({ redirectTo: 'cedar-goods' });
  await expect(storefrontStore('old-cedar', 'about', { q: 'mug', tag: ['a', 'b'], none: undefined })).rejects.toThrow('REDIRECT /s/cedar-goods/about?q=mug&tag=a&tag=b');
});

test('a handle in another case is redirected to its canonical spelling', async () => {
  jest.mocked(storeByHandle).mockResolvedValue({ store: cedar });
  await expect(storefrontStore('Cedar-Goods', '')).rejects.toThrow('REDIRECT /s/cedar-goods');
});

const WALLET = `G${'B'.repeat(55)}`;

test('a wallet in the handle place is a 308 to that wallet\'s first store, keeping the sub-path and query (R3)', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  await expect(storefrontStore(WALLET, 'cart', { x: '1' })).rejects.toThrow('REDIRECT /s/cedar-goods/cart?x=1');
  expect(firstStoreOfWallet).toHaveBeenCalledWith(WALLET);
  expect(storeByHandle).not.toHaveBeenCalled();
});

test('a wallet typed in lower case is the same wallet', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  await expect(storefrontStore(WALLET.toLowerCase(), '')).rejects.toThrow('REDIRECT /s/cedar-goods');
  expect(firstStoreOfWallet).toHaveBeenCalledWith(WALLET);
});

test('a wallet with no store is the 404 page', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(null);
  await expect(storefrontStore(WALLET, '')).rejects.toThrow('NOT_FOUND');
  expect(storeByHandle).not.toHaveBeenCalled();
});

test('the preview layout gets no store for a wallet in the handle place (its page redirects)', async () => {
  const { currentStore } = await import('@/lib/stores/storefrontPage');
  await expect(currentStore(WALLET)).resolves.toBeNull();
  expect(storeByHandle).not.toHaveBeenCalled();
});

test('the preview layout gets the store with its owning account for a current handle', async () => {
  const { currentStore } = await import('@/lib/stores/storefrontPage');
  jest.mocked(storeByHandle).mockResolvedValue({ store: { ...cedar, ownerWallet: null } });
  await expect(currentStore('cedar-goods')).resolves.toEqual({ handle: 'cedar-goods', ownerWallet: '', ownerId: 'acct-1' });
});
