/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { firstStoreOf, firstStoreOfWallet, maxStoresPerOwner, resolvePublicStore, resolveStoreKey, storeByHandle, storefrontPath, storesOf } from '@/lib/stores/queries';

const WALLET = `G${'A'.repeat(55)}`;

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
    store: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    storeHandleRedirect: { findUnique: jest.fn(), findMany: jest.fn() },
  },
}));

const db = jest.mocked(prisma, { shallow: false });
const created = new Date('2026-12-01T00:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', handle: 'new-name', name: 'New Name', createdAt: created, userId: 'u1', user: { publicKey: 'OWNER' }, ...over,
});
const ref = { id: 's1', handle: 'new-name', name: 'New Name', ownerId: 'u1', ownerWallet: 'OWNER', createdAt: created };

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.MAX_STORES_PER_OWNER;
  db.store.findUnique.mockResolvedValue(null);
  db.storeHandleRedirect.findUnique.mockResolvedValue(null);
  (db.$transaction as jest.Mock).mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  db.storeHandleRedirect.findMany.mockResolvedValue([]);
});

describe('storeByHandle', () => {
  test('finds a store by its current handle, case-insensitively', async () => {
    db.store.findUnique.mockResolvedValue(row() as never);
    await expect(storeByHandle(' New-Name ')).resolves.toEqual({ store: ref });
    expect(db.store.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { handle: 'new-name' } }));
  });

  test('an old handle returns the current one to redirect to', async () => {
    db.storeHandleRedirect.findUnique.mockResolvedValue({ handle: 'old-name', store: row() } as never);
    await expect(storeByHandle('Old-Name')).resolves.toEqual({ redirectTo: 'new-name' });
    expect(db.storeHandleRedirect.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { handle: 'old-name' } }));
  });

  test('an unknown or malformed handle is null', async () => {
    await expect(storeByHandle('nobody-here')).resolves.toBeNull();
    await expect(storeByHandle('../x')).resolves.toBeNull();
    await expect(storeByHandle('')).resolves.toBeNull();
  });
});

describe('first store and store list', () => {
  test('firstStoreOf finds the account\'s store, ordered by createdAt then id', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(firstStoreOf('u1')).resolves.toEqual(ref);
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
  });

  test('firstStoreOfWallet finds the first store of the account that has the wallet', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(firstStoreOfWallet('OWNER')).resolves.toEqual(ref);
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { user: { publicKey: 'OWNER' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
  });

  test('a store of an account without a wallet has ownerWallet null', async () => {
    db.store.findFirst.mockResolvedValue(row({ user: { publicKey: null } }) as never);
    await expect(firstStoreOf('u1')).resolves.toEqual({ ...ref, ownerWallet: null });
  });

  test('firstStoreOf returns null for an account without stores', async () => {
    db.store.findFirst.mockResolvedValue(null);
    await expect(firstStoreOf('NOBODY')).resolves.toBeNull();
  });

  test('storesOf lists the first store first', async () => {
    db.store.findMany.mockResolvedValue([row(), row({ id: 's2', handle: 'second', name: null })] as never);
    await expect(storesOf('u1')).resolves.toEqual([ref, { ...ref, id: 's2', handle: 'second', name: '' }]);
    expect(db.store.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
  });
});

describe('a store left without a handle (failed startup backfill)', () => {
  type FindManyArgs = { where: { handle?: { in: string[] } } };
  // findMany lists the owner's stores, or (with handle: { in }) checks which handles are taken: none are.
  const listing = (rows: unknown[]) => db.store.findMany.mockImplementation(((args: FindManyArgs) =>
    Promise.resolve(args.where.handle ? [] : rows)) as never);
  const healed = (handle: string) => {
    db.store.updateMany.mockResolvedValue({ count: 1 });
    db.store.findUnique.mockImplementation(((args: { select: Record<string, unknown> }) =>
      Promise.resolve(row(args.select.theme
        ? { handle: null, theme: { brandName: 'Cedar Goods' }, userId: 'u1' }
        : { handle }))) as never);
  };

  test('firstStoreOf gives it a handle from its name and saves it instead of throwing', async () => {
    db.store.findFirst.mockResolvedValue(row({ handle: null, userId: 'u1' }) as never);
    listing([]);
    healed('cedar-goods');
    await expect(firstStoreOf('u1')).resolves.toEqual({ ...ref, handle: 'cedar-goods' });
    expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'cedar-goods' } });
    expect((db.$executeRaw as jest.Mock).mock.calls[0][1]).toBe('u1');
  });

  test('storesOf heals it the same way and keeps the order', async () => {
    listing([row({ id: 's0', handle: 'first' }), row({ handle: null, userId: 'u1' })]);
    healed('cedar-goods');
    const stores = await storesOf('u1');
    expect(stores.map((s) => s.handle)).toEqual(['first', 'cedar-goods']);
    expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'cedar-goods' } });
  });
});

describe('resolvePublicStore', () => {
  test('uses the store handle', async () => {
    db.store.findUnique.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams(`store=new-name&publicKey=${WALLET}`))).resolves.toEqual(ref);
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('follows an old handle to the current store', async () => {
    db.storeHandleRedirect.findUnique.mockResolvedValue({ handle: 'old-name', store: row() } as never);
    await expect(resolvePublicStore(new URLSearchParams('store=old-name'))).resolves.toEqual(ref);
  });

  test('an unknown handle is null and does not fall back to publicKey', async () => {
    await expect(resolvePublicStore(new URLSearchParams(`store=missing&publicKey=${WALLET}`))).resolves.toBeNull();
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('a legacy publicKey wallet is the first store', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams(`publicKey=${WALLET}`))).resolves.toEqual(ref);
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { user: { publicKey: WALLET } } }));
    expect(db.store.findUnique).not.toHaveBeenCalled();
  });

  test('a store value in wallet format is the owner\'s first store (shopper clients send store=<wallet>)', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams(`store=${WALLET}`))).resolves.toEqual(ref);
    expect(db.store.findUnique).not.toHaveBeenCalled();
  });

  test('a legacy publicKey that is not a wallet is a handle', async () => {
    db.store.findUnique.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams('publicKey=New-Name'))).resolves.toEqual(ref);
    expect(db.store.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { handle: 'new-name' } }));
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('a wallet with no store is null', async () => {
    db.store.findFirst.mockResolvedValue(null);
    await expect(resolvePublicStore(new URLSearchParams(`store=${WALLET}`))).resolves.toBeNull();
  });

  test('neither parameter, or an empty one, is null', async () => {
    await expect(resolvePublicStore(new URLSearchParams())).resolves.toBeNull();
    await expect(resolvePublicStore(new URLSearchParams('store='))).resolves.toBeNull();
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });
});

describe('resolveStoreKey', () => {
  test('a wallet is its first store, any other string a handle', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(resolveStoreKey(WALLET)).resolves.toEqual(ref);
    db.store.findUnique.mockResolvedValue(row() as never);
    await expect(resolveStoreKey('new-name')).resolves.toEqual(ref);
  });

  test.each([[undefined], [null], [42], [''], ['x'.repeat(200)], [`${WALLET.toLowerCase()}`]])('%p resolves to nothing', async (value) => {
    await expect(resolveStoreKey(value)).resolves.toBeNull();
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });
});

describe('storefrontPath', () => {
  test.each([
    ['cedar', undefined, '/s/cedar'],
    ['cedar', '', '/s/cedar'],
    ['cedar', 'cart', '/s/cedar/cart'],
    ['cedar', '/order/3', '/s/cedar/order/3'],
    ['cedar', 'products?q=a', '/s/cedar/products?q=a'],
  ])('(%p, %p) is %p', (handle, rest, expected) => {
    expect(storefrontPath(handle, rest)).toBe(expected);
  });
});

describe('maxStoresPerOwner', () => {
  test.each([[undefined, 1], ['2', 2], ['5', 5], ['0', 1], ['-1', 1], ['abc', 1], ['', 1], ['2.5', 1]])('%p gives %p', (value, expected) => {
    if (value === undefined) delete process.env.MAX_STORES_PER_OWNER;
    else process.env.MAX_STORES_PER_OWNER = value;
    expect(maxStoresPerOwner()).toBe(expected);
  });
});
