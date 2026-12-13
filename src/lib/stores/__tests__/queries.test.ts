/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { firstStoreOf, maxStoresPerOwner, resolvePublicStore, storeByHandle, storesOf } from '@/lib/stores/queries';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    store: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    storeHandleRedirect: { findUnique: jest.fn() },
  },
}));

const db = jest.mocked(prisma, { shallow: false });
const created = new Date('2026-12-01T00:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', handle: 'new-name', name: 'New Name', createdAt: created, user: { publicKey: 'OWNER' }, ...over,
});
const ref = { id: 's1', handle: 'new-name', name: 'New Name', ownerWallet: 'OWNER', createdAt: created };

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.MAX_STORES_PER_OWNER;
  db.store.findUnique.mockResolvedValue(null);
  db.storeHandleRedirect.findUnique.mockResolvedValue(null);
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
  test('firstStoreOf orders by createdAt then id', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(firstStoreOf('OWNER')).resolves.toEqual(ref);
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { user: { publicKey: 'OWNER' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
  });

  test('firstStoreOf returns null for a wallet without stores', async () => {
    db.store.findFirst.mockResolvedValue(null);
    await expect(firstStoreOf('NOBODY')).resolves.toBeNull();
  });

  test('storesOf lists the first store first', async () => {
    db.store.findMany.mockResolvedValue([row(), row({ id: 's2', handle: 'second', name: null })] as never);
    await expect(storesOf('OWNER')).resolves.toEqual([ref, { ...ref, id: 's2', handle: 'second', name: '' }]);
    expect(db.store.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { user: { publicKey: 'OWNER' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
  });
});

describe('resolvePublicStore', () => {
  test('uses the store handle', async () => {
    db.store.findUnique.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams('store=new-name&publicKey=OTHER'))).resolves.toEqual(ref);
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('follows an old handle to the current store', async () => {
    db.storeHandleRedirect.findUnique.mockResolvedValue({ handle: 'old-name', store: row() } as never);
    await expect(resolvePublicStore(new URLSearchParams('store=old-name'))).resolves.toEqual(ref);
  });

  test('an unknown handle is null and does not fall back to publicKey', async () => {
    await expect(resolvePublicStore(new URLSearchParams('store=missing&publicKey=OWNER'))).resolves.toBeNull();
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('falls back to the legacy publicKey as the first store', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(resolvePublicStore(new URLSearchParams('publicKey=OWNER'))).resolves.toEqual(ref);
  });

  test('neither parameter is null', async () => {
    await expect(resolvePublicStore(new URLSearchParams())).resolves.toBeNull();
  });
});

describe('maxStoresPerOwner', () => {
  test.each([[undefined, 1], ['2', 2], ['5', 5], ['0', 1], ['-1', 1], ['abc', 1], ['', 1], ['2.5', 1]])('%p gives %p', (value, expected) => {
    if (value === undefined) delete process.env.MAX_STORES_PER_OWNER;
    else process.env.MAX_STORES_PER_OWNER = value;
    expect(maxStoresPerOwner()).toBe(expected);
  });
});
