/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { createStore, ensureFirstStore, handleNameOf, healStoreHandle, pickFreeHandle, renameHandle } from '@/lib/stores/create';
import { validateHandle } from '@/lib/stores/handle';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
    user: { upsert: jest.fn() },
    store: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    storeHandleRedirect: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), delete: jest.fn() },
    accountSubscription: { findUnique: jest.fn() },
    platformBillingPolicy: { findFirst: jest.fn() },
    platformBillingSettings: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), createMany: jest.fn() },
  },
}));

const db = jest.mocked(prisma, { shallow: false });
const created = new Date('2026-12-01T00:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', handle: 'cedar', name: 'Cedar', createdAt: created, userId: 'u1', user: { publicKey: 'OWNER' }, ...over,
});
const duplicate = () => new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
  code: 'P2002', clientVersion: 'test', meta: { target: ['handle'] },
});

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.MAX_STORES_PER_OWNER;
  setStoreLimit(1);
  (db.$transaction as jest.Mock).mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  db.user.upsert.mockResolvedValue({ id: 'u1' } as never);
  db.store.findMany.mockResolvedValue([]);
  db.storeHandleRedirect.findMany.mockResolvedValue([]);
  db.store.findFirst.mockResolvedValue(null);
  db.store.count.mockResolvedValue(0);
  db.store.create.mockImplementation(((args: { data: { userId: string; handle: string; name?: string } }) =>
    Promise.resolve(row({ id: 'new', userId: args.data.userId, handle: args.data.handle, name: args.data.name ?? null }))) as never);
});

// The billing settings row holds the store limit.
function setStoreLimit(storeLimit: number) {
  db.platformBillingSettings.findUnique.mockResolvedValue({
    storeLimit, trialDays: 14, graceDays: 7, billingAddress: null,
  } as never);
}

const lockCall = () => (db.$executeRaw as jest.Mock).mock.calls[0];

describe('createStore', () => {
  test('locks the owner inside a transaction before anything else', async () => {
    await createStore('u1', { name: 'Cedar Goods' });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    const [strings, userId] = lockCall();
    expect((strings as string[]).join('$1')).toBe('SELECT pg_advisory_xact_lock(hashtext($1))');
    expect(userId).toBe('u1');
    const lockOrder = (db.$executeRaw as jest.Mock).mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(db.store.count.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(db.store.create.mock.invocationCallOrder[0]);
  });

  test('rejects with the limit message when the store limit is 1 and one store exists', async () => {
    db.store.count.mockResolvedValue(1);
    await expect(createStore('u1', { name: 'Second' })).rejects.toEqual(
      new ApiError(409, 'You have reached the store limit for your account.'));
    expect(db.store.create).not.toHaveBeenCalled();
  });

  test('counts the store limit per account, never creating a user', async () => {
    db.store.count.mockResolvedValue(1);
    await expect(createStore('acct-1', { name: 'Second' })).rejects.toEqual(
      new ApiError(409, 'You have reached the store limit for your account.'));
    expect(lockCall()[1]).toBe('acct-1');
    expect(db.store.count).toHaveBeenCalledWith({ where: { userId: 'acct-1' } });
    expect(db.user.upsert).not.toHaveBeenCalled();
  });

  test('creates a second store when the store limit is 2', async () => {
    setStoreLimit(2);
    db.store.count.mockResolvedValue(1);
    const store = await createStore('u1', { name: 'Second Shop' });
    expect(store).toEqual({ id: 'new', handle: 'second-shop', name: 'Second Shop', ownerId: 'u1', ownerWallet: 'OWNER', createdAt: created });
    expect(db.store.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { userId: 'u1', name: 'Second Shop', handle: 'second-shop', layout: [], theme: {} },
    }));
  });

  test('the stored limit wins over MAX_STORES_PER_OWNER', async () => {
    process.env.MAX_STORES_PER_OWNER = '5';
    db.store.count.mockResolvedValue(1);
    await expect(createStore('u1', { name: 'Second' })).rejects.toMatchObject({ status: 409 });
  });

  test('reads the store limit inside the transaction, after the owner lock', async () => {
    const txFind = jest.fn().mockResolvedValue({ storeLimit: 1, trialDays: 14, graceDays: 7, billingAddress: null });
    (db.$transaction as jest.Mock).mockImplementation((fn: (tx: typeof prisma) => unknown) =>
      fn({ ...prisma, platformBillingSettings: { ...prisma.platformBillingSettings, findUnique: txFind } } as unknown as typeof prisma));
    db.store.count.mockResolvedValue(1);
    await expect(createStore('u1', { name: 'Second' })).rejects.toMatchObject({ status: 409 });
    expect(txFind).toHaveBeenCalledTimes(1);
    expect(db.platformBillingSettings.findUnique).not.toHaveBeenCalled();
    expect((db.$executeRaw as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(txFind.mock.invocationCallOrder[0]);
  });

  test('an explicit handle that is taken by a store returns 409 instead of a suffix', async () => {
    db.store.findMany.mockResolvedValue([{ handle: 'cedar' }] as never);
    await expect(createStore('u1', { name: 'Cedar', handle: 'cedar' })).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
    expect(db.store.create).not.toHaveBeenCalled();
  });

  test('an explicit handle held as another store\'s redirect returns 409', async () => {
    db.storeHandleRedirect.findMany.mockResolvedValue([{ handle: 'cedar' }] as never);
    await expect(createStore('u1', { name: 'Cedar', handle: 'Cedar' })).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
  });

  test('an explicit handle lost to a concurrent insert returns 409', async () => {
    db.store.create.mockRejectedValue(duplicate());
    await expect(createStore('u1', { name: 'Cedar', handle: 'cedar' })).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
  });

  test('an invalid explicit handle returns 400 with the rule', async () => {
    await expect(createStore('u1', { name: 'Cedar', handle: 'admin' })).rejects.toEqual(new ApiError(400, 'That handle is reserved.'));
  });

  test('a suggested handle collision is suffixed', async () => {
    db.store.findMany.mockResolvedValue([{ handle: 'cedar' }] as never);
    await expect(createStore('u1', { name: 'Cedar' })).resolves.toMatchObject({ handle: 'cedar-2' });
  });

  test('a suffix on a 63-character handle cuts the base so the result stays valid', async () => {
    const long = `${'a'.repeat(61)}-b`;
    db.store.findMany.mockResolvedValue([{ handle: long }] as never);
    const { handle } = await createStore('u1', { name: long });
    expect(handle).toBe(`${'a'.repeat(61)}-2`);
    expect(handle.length).toBeLessThanOrEqual(63);
  });
});

describe('ensureFirstStore', () => {
  test('returns the earliest store under the owner lock without creating one', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await expect(ensureFirstStore('u1')).resolves.toEqual({ id: 's1', handle: 'cedar', name: 'Cedar', ownerId: 'u1', ownerWallet: 'OWNER', createdAt: created });
    expect(db.user.upsert).not.toHaveBeenCalled();
    expect(lockCall()[1]).toBe('u1');
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }));
    expect(db.store.create).not.toHaveBeenCalled();
    expect(db.store.updateMany).not.toHaveBeenCalled();
  });

  test('gives a first store left without a handle (failed backfill) one under the owner lock', async () => {
    db.store.findFirst.mockResolvedValue(row({ handle: null, name: 'Ignored', theme: { brandName: 'Cedar Goods' } }) as never);
    db.store.findMany.mockResolvedValue([{ handle: 'cedar-goods' }] as never);
    db.store.updateMany.mockResolvedValue({ count: 1 });
    db.store.findUnique.mockResolvedValue(row({ handle: 'cedar-goods-2' }) as never);
    await expect(ensureFirstStore('u1')).resolves.toMatchObject({ id: 's1', handle: 'cedar-goods-2' });
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ theme: true }) }));
    expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'cedar-goods-2' } });
    expect(db.store.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's1' } }));
    const lockOrder = (db.$executeRaw as jest.Mock).mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(db.store.updateMany.mock.invocationCallOrder[0]);
    expect(db.store.create).not.toHaveBeenCalled();
  });

  test('a first store without a handle or names gets my-store', async () => {
    db.store.findFirst.mockResolvedValue(row({ handle: null, name: null, theme: {} }) as never);
    db.store.updateMany.mockResolvedValue({ count: 1 });
    db.store.findUnique.mockResolvedValue(row({ handle: 'my-store' }) as never);
    await expect(ensureFirstStore('u1')).resolves.toMatchObject({ handle: 'my-store' });
    expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'my-store' } });
  });

  test('uses the handle a concurrent backfill gave the store when the update finds it already set', async () => {
    db.store.findFirst.mockResolvedValue(row({ handle: null, name: 'Cedar', theme: {} }) as never);
    db.store.updateMany.mockResolvedValue({ count: 0 });
    db.store.findUnique.mockResolvedValue(row({ handle: 'cedar-from-backfill' }) as never);
    await expect(ensureFirstStore('u1')).resolves.toMatchObject({ handle: 'cedar-from-backfill' });
  });

  test('creates the first store with my-store, suffixing -2, -3 past taken handles and redirects', async () => {
    db.store.findMany.mockResolvedValue([{ handle: 'my-store' }] as never);
    db.storeHandleRedirect.findMany.mockResolvedValue([{ handle: 'my-store-2' }] as never);
    await expect(ensureFirstStore('u1')).resolves.toMatchObject({ handle: 'my-store-3', name: '' });
    expect(db.store.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { userId: 'u1', handle: 'my-store-3', layout: [], theme: {} },
    }));
  });

  test('derives the first-save handle from the store name passed by the save', async () => {
    await expect(ensureFirstStore('u1', 'Cedar Goods')).resolves.toMatchObject({ handle: 'cedar-goods' });
    expect(db.store.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { userId: 'u1', handle: 'cedar-goods', layout: [], theme: {} },
    }));
  });

  test('a blank store name falls back to my-store', async () => {
    await expect(ensureFirstStore('u1', '   ')).resolves.toMatchObject({ handle: 'my-store' });
  });

  test('retries the handle choice when another owner inserts it first', async () => {
    db.store.create.mockRejectedValueOnce(duplicate());
    db.store.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ handle: 'my-store' }] as never);
    await expect(ensureFirstStore('u1')).resolves.toMatchObject({ handle: 'my-store-2' });
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });

  test('creates the store for an email-only account', async () => {
    db.store.create.mockImplementation(((args: { data: { userId: string; handle: string } }) =>
      Promise.resolve(row({ id: 'new', userId: args.data.userId, handle: args.data.handle, name: null, user: { publicKey: null } }))) as never);
    await expect(ensureFirstStore('acct-email', 'Cedar')).resolves.toEqual({
      id: 'new', handle: 'cedar', name: '', ownerId: 'acct-email', ownerWallet: null, createdAt: created,
    });
    expect(lockCall()[1]).toBe('acct-email');
    expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'acct-email' } }));
    expect(db.store.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { userId: 'acct-email', handle: 'cedar', layout: [], theme: {} },
    }));
    expect(db.user.upsert).not.toHaveBeenCalled();
  });

  test('does not count toward or check the store cap when a store exists', async () => {
    db.store.findFirst.mockResolvedValue(row() as never);
    await ensureFirstStore('u1');
    expect(db.store.count).not.toHaveBeenCalled();
  });
});

describe('pickFreeHandle', () => {
  // Every handle of the sequential series (base, base-2, base-3…) is taken.
  const takeSeries = (base: string) => db.store.findMany.mockImplementation(((args: { where: { handle: { in: string[] } } }) =>
    Promise.resolve(args.where.handle.in.filter((h) => h === base || /-\d{1,3}$/.test(h))
      .map((handle) => ({ handle })))) as never);

  test('tries the sequential series in one query', async () => {
    db.store.findMany.mockResolvedValue([{ handle: 'cedar' }] as never);
    await expect(pickFreeHandle(prisma, 'cedar')).resolves.toBe('cedar-2');
    expect(db.store.findMany).toHaveBeenCalledTimes(1);
  });

  test('an exhausted sequential series yields a random-suffix handle that passes validateHandle', async () => {
    takeSeries('my-store');
    const handle = await pickFreeHandle(prisma, 'my-store');
    expect(handle).toMatch(/^my-store-[a-z0-9]{5}$/);
    expect(validateHandle(handle)).toEqual({ ok: true, handle });
    expect(db.store.findMany.mock.calls.length).toBeLessThanOrEqual(2);
  });

  test('a random suffix on a 63-character base stays within 63 characters', async () => {
    const long = `${'a'.repeat(61)}-b`;
    takeSeries(long);
    const handle = await pickFreeHandle(prisma, long);
    expect(handle).toMatch(/^a{57}-[a-z0-9]{5}$/);
    expect(validateHandle(handle).ok).toBe(true);
  });

  test('retries random suffixes a few times, then gives up instead of scanning on', async () => {
    db.store.findMany.mockImplementation(((args: { where: { handle: { in: string[] } } }) =>
      Promise.resolve(args.where.handle.in.map((handle) => ({ handle })))) as never);
    await expect(pickFreeHandle(prisma, 'cedar')).rejects.toThrow('No free handle');
    expect(db.store.findMany.mock.calls.length).toBeLessThanOrEqual(5);
  });
});

describe('healStoreHandle', () => {
  test('gives a store without a handle one from its name under the owner lock and saves it', async () => {
    db.store.findUnique
      .mockResolvedValueOnce(row({ handle: null, theme: { brandName: 'Cedar Goods' } }) as never)
      .mockResolvedValueOnce(row({ handle: 'cedar-goods' }) as never);
    db.store.updateMany.mockResolvedValue({ count: 1 });
    await expect(healStoreHandle('u1', 's1')).resolves.toMatchObject({ id: 's1', handle: 'cedar-goods' });
    expect(lockCall()[1]).toBe('u1');
    expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'cedar-goods' } });
  });

  test('returns the handle another request gave the store meanwhile', async () => {
    db.store.findUnique.mockResolvedValueOnce(row({ handle: 'cedar' }) as never);
    await expect(healStoreHandle('u1', 's1')).resolves.toMatchObject({ handle: 'cedar' });
    expect(db.store.updateMany).not.toHaveBeenCalled();
  });
});

describe('renameHandle', () => {
  const DAY = 24 * 60 * 60 * 1000;
  type Redirect = { handle: string; storeId: string; createdAt: Date };
  // A small in-memory store s1 and its redirect rows, so a sequence of renames sees its own writes.
  let state: { handle: string; handleRenamedAt: Date[] };
  let redirects: Map<string, Redirect>;

  beforeEach(() => {
    state = { handle: 'old-name', handleRenamedAt: [] };
    redirects = new Map();
    db.store.findUnique.mockImplementation(((args: { where: { id?: string; handle?: string } }) =>
      Promise.resolve(args.where.id === 's1' ? row({ ...state }) : null)) as never);
    db.storeHandleRedirect.findUnique.mockImplementation(((args: { where: { handle: string } }) =>
      Promise.resolve(redirects.get(args.where.handle) ?? null)) as never);
    db.storeHandleRedirect.delete.mockImplementation(((args: { where: { handle: string } }) => {
      redirects.delete(args.where.handle);
      return Promise.resolve({});
    }) as never);
    db.storeHandleRedirect.create.mockImplementation(((args: { data: { handle: string; storeId: string } }) => {
      redirects.set(args.data.handle, { ...args.data, createdAt: new Date() });
      return Promise.resolve({});
    }) as never);
    db.store.update.mockImplementation(((args: { data: { handle: string; handleRenamedAt: Date[] } }) => {
      state = { handle: args.data.handle, handleRenamedAt: args.data.handleRenamedAt };
      return Promise.resolve(row({ handle: state.handle }));
    }) as never);
  });

  test('keeps the old handle as a redirect and logs the rename in the same transaction', async () => {
    await expect(renameHandle('s1', 'New-Name')).resolves.toMatchObject({ handle: 'new-name' });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.storeHandleRedirect.create).toHaveBeenCalledWith({ data: { handle: 'old-name', storeId: 's1' } });
    const { where, data } = db.store.update.mock.calls[0][0] as { where: unknown; data: { handle: string; handleRenamedAt: Date[] } };
    expect(where).toEqual({ id: 's1' });
    expect(data.handle).toBe('new-name');
    expect(data.handleRenamedAt).toHaveLength(1);
    expect(Math.abs(Date.now() - data.handleRenamedAt[0].getTime())).toBeLessThan(5000);
  });

  test('the 4th rename within 30 days returns 429', async () => {
    const recent = new Date(Date.now() - 29 * DAY);
    state.handleRenamedAt = [recent, recent, recent];
    await expect(renameHandle('s1', 'new-name')).rejects.toEqual(new ApiError(429, 'You can change the handle 3 times in 30 days.'));
    expect(db.store.update).not.toHaveBeenCalled();
    expect(db.storeHandleRedirect.create).not.toHaveBeenCalled();
  });

  test('A→B→A→B ping-pong is still limited: the 4th rename within 30 days returns 429', async () => {
    await renameHandle('s1', 'new-name');
    await renameHandle('s1', 'old-name');
    await renameHandle('s1', 'new-name');
    await expect(renameHandle('s1', 'old-name')).rejects.toEqual(new ApiError(429, 'You can change the handle 3 times in 30 days.'));
    expect(state.handle).toBe('new-name');
    expect(state.handleRenamedAt).toHaveLength(3);
    // Each rename back took its redirect row back: only the current other handle is a redirect.
    expect([...redirects.keys()]).toEqual(['old-name']);
  });

  test('renames older than 30 days do not count and are dropped from the log', async () => {
    const old = new Date(Date.now() - 31 * DAY);
    const recent = new Date(Date.now() - 2 * DAY);
    state.handleRenamedAt = [old, old, old, recent, recent];
    await expect(renameHandle('s1', 'new-name')).resolves.toMatchObject({ handle: 'new-name' });
    expect(state.handleRenamedAt).toHaveLength(3);
    expect(state.handleRenamedAt.slice(0, 2)).toEqual([recent, recent]);
  });

  test('renaming back to its own old handle deletes that redirect and succeeds', async () => {
    redirects.set('new-name', { handle: 'new-name', storeId: 's1', createdAt: created });
    await expect(renameHandle('s1', 'new-name')).resolves.toMatchObject({ handle: 'new-name' });
    expect(db.storeHandleRedirect.delete).toHaveBeenCalledWith({ where: { handle: 'new-name' } });
    expect(db.storeHandleRedirect.create).toHaveBeenCalledWith({ data: { handle: 'old-name', storeId: 's1' } });
  });

  test('a handle held by another store or its redirect returns 409', async () => {
    db.store.findUnique.mockImplementation(((args: { where: { id?: string; handle?: string } }) =>
      Promise.resolve(args.where.id === 's1' ? row({ ...state }) : row({ id: 's2', handle: 'new-name' }))) as never);
    await expect(renameHandle('s1', 'new-name')).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
    db.store.findUnique.mockImplementation(((args: { where: { id?: string } }) =>
      Promise.resolve(args.where.id === 's1' ? row({ ...state }) : null)) as never);
    redirects.set('new-name', { handle: 'new-name', storeId: 's2', createdAt: created });
    await expect(renameHandle('s1', 'new-name')).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
    expect(db.store.update).not.toHaveBeenCalled();
  });

  test('a concurrent claim of the new handle returns 409', async () => {
    db.store.update.mockRejectedValue(duplicate());
    await expect(renameHandle('s1', 'new-name')).rejects.toEqual(new ApiError(409, 'That handle is taken.'));
  });

  test('an unknown store returns 404 and an invalid handle 400', async () => {
    await expect(renameHandle('nope', 'new-name')).rejects.toMatchObject({ status: 404 });
    await expect(renameHandle('s1', 'x')).rejects.toMatchObject({ status: 400 });
  });

  test('renaming to the current handle (after normalizing) changes nothing and does not count', async () => {
    const recent = new Date(Date.now() - DAY);
    state.handleRenamedAt = [recent, recent, recent];
    await expect(renameHandle('s1', ' Old-Name ')).resolves.toMatchObject({ handle: 'old-name' });
    expect(db.store.update).not.toHaveBeenCalled();
    expect(db.storeHandleRedirect.create).not.toHaveBeenCalled();
  });
});

describe('handleNameOf', () => {
  const store = (over: Record<string, unknown> = {}) => ({ name: null, theme: null, navigation: null, publishedNavigation: null, ...over });

  test.each([
    ['theme.brandName first', store({ theme: { brandName: 'Cedar' }, navigation: { brand: 'Nav' }, publishedNavigation: { brand: 'Pub' }, name: 'Name' }), 'Cedar'],
    ['then the draft navigation brand', store({ theme: { brandName: '  ' }, navigation: { brand: 'Nav Brand' }, publishedNavigation: { brand: 'Pub' }, name: 'Name' }), 'Nav Brand'],
    ['then the published navigation brand', store({ theme: {}, navigation: { brand: ' ' }, publishedNavigation: { brand: 'Pub Brand' }, name: 'Name' }), 'Pub Brand'],
    ['then the name', store({ navigation: { style: 'header' }, publishedNavigation: [], name: 'Store Name' }), 'Store Name'],
    ['else blank', store({ name: '  ', navigation: { brand: 7 } }), ''],
  ])('%s', (_label, input, expected) => {
    expect(handleNameOf(input)).toBe(expected);
  });

  test('a store without navigation columns still works', () => {
    expect(handleNameOf({ name: 'Cedar', theme: {} })).toBe('Cedar');
  });
});

test('ensureFirstStore names a missing handle from a legacy navigation brand', async () => {
  db.store.findFirst.mockResolvedValue(row({ handle: null, name: null, theme: {}, navigation: { brand: 'Old Brand' }, publishedNavigation: null }) as never);
  db.store.findUnique.mockResolvedValue(row({ handle: 'old-brand' }) as never);
  await ensureFirstStore('u1');
  expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 's1', handle: null }, data: { handle: 'old-brand' } });
  expect(db.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ navigation: true, publishedNavigation: true }) }));
});
