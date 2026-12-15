/** @jest-environment node */
import { GET } from '@/app/store/[publicKey]/[[...rest]]/route';
import { firstStoreOfWallet } from '@/lib/stores/queries';

jest.mock('@/lib/stores/queries', () => ({ ...jest.requireActual('@/lib/stores/queries'), firstStoreOfWallet: jest.fn() }));

const WALLET = `G${'B'.repeat(55)}`;
const cedar = { id: 's1', handle: 'cedar-goods', name: 'Cedar', ownerId: 'acct-1', ownerWallet: WALLET, createdAt: new Date() };
const call = (path: string, publicKey: string, rest?: string[]) =>
  GET(new Request(`http://localhost${path}`), { params: Promise.resolve({ publicKey, ...(rest ? { rest } : {}) }) });

beforeEach(() => jest.mocked(firstStoreOfWallet).mockReset());

test('the old storefront address is a 308 to the first store, keeping the sub-path and query', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  const res = await call(`/store/${WALLET}/cart?x=1`, WALLET, ['cart']);
  expect(res.status).toBe(308);
  expect(res.headers.get('location')).toBe('/s/cedar-goods/cart?x=1');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(firstStoreOfWallet).toHaveBeenCalledWith(WALLET);
});

test('the home and deep paths redirect too, with each segment kept', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  expect((await call(`/store/${WALLET}`, WALLET)).headers.get('location')).toBe('/s/cedar-goods');
  const deep = await call(`/store/${WALLET}/preview/about`, WALLET, ['preview', 'about']);
  expect(deep.headers.get('location')).toBe('/s/cedar-goods/preview/about');
});

test('the Location never names the host the request was sent to', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  const res = await GET(new Request(`http://attacker.example/store/${WALLET}/cart?x=1`, { headers: { host: 'attacker.example' } }),
    { params: Promise.resolve({ publicKey: WALLET, rest: ['cart'] }) });
  expect(res.headers.get('location')).toBe('/s/cedar-goods/cart?x=1');
  expect(res.headers.get('location')).not.toContain('attacker');
});

test('a wallet typed in lower case is the same wallet', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(cedar);
  const res = await call(`/store/${WALLET.toLowerCase()}`, WALLET.toLowerCase());
  expect(res.status).toBe(308);
  expect(firstStoreOfWallet).toHaveBeenCalledWith(WALLET);
});

test('a wallet with no store is 404', async () => {
  jest.mocked(firstStoreOfWallet).mockResolvedValue(null);
  expect((await call(`/store/${WALLET}`, WALLET)).status).toBe(404);
});

test('a value that is not a wallet is 404 without a lookup', async () => {
  const res = await call('/store/cedar-goods/cart', 'cedar-goods', ['cart']);
  expect(res.status).toBe(404);
  expect(firstStoreOfWallet).not.toHaveBeenCalled();
});
