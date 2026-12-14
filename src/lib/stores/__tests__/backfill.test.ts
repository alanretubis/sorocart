/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { backfillFirstPublishedAt, backfillStoreHandles } from '@/lib/stores/backfill';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    $executeRaw: jest.fn(),
    store: { count: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    storeHandleRedirect: { findMany: jest.fn() },
  },
}));

const db = jest.mocked(prisma, { shallow: false });
type FindArgs = { where: { handle: null | { in: string[] } } };
let existing: string[];
let pending: Array<{ id: string; name: string | null; theme: unknown; navigation?: unknown; publishedNavigation?: unknown }>;

beforeEach(() => {
  jest.resetAllMocks();
  existing = [];
  pending = [];
  (db.$transaction as jest.Mock).mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  db.store.count.mockImplementation((() => Promise.resolve(pending.length)) as never);
  db.store.findMany.mockImplementation(((args: FindArgs) => {
    if (args.where.handle === null) return Promise.resolve(pending);
    const wanted = args.where.handle.in;
    return Promise.resolve(existing.filter((h) => wanted.includes(h)).map((handle) => ({ handle })));
  }) as never);
  db.storeHandleRedirect.findMany.mockResolvedValue([]);
  db.store.updateMany.mockResolvedValue({ count: 1 });
});

const assigned = () => db.store.updateMany.mock.calls.map(([args]) => [args.where?.id, (args.data as { handle: string }).handle]);

test('names from theme.brandName, then name, then my-store', async () => {
  pending = [
    { id: 'a', name: 'Ignored', theme: { brandName: 'Cedar Goods' } },
    { id: 'b', name: 'Pine Shop', theme: { brandName: '  ' } },
    { id: 'c', name: null, theme: {} },
    { id: 'd', name: '', theme: null },
  ];
  await expect(backfillStoreHandles()).resolves.toEqual({ assigned: 4 });
  expect(assigned()).toEqual([['a', 'cedar-goods'], ['b', 'pine-shop'], ['c', 'my-store'], ['d', 'my-store-2']]);
  expect(db.store.updateMany).toHaveBeenCalledWith({ where: { id: 'a', handle: null }, data: { handle: 'cedar-goods' } });
});

test('a legacy store is named from its navigation brand, draft before published', async () => {
  pending = [
    { id: 'a', name: null, theme: {}, navigation: { brand: 'Harbor Books' }, publishedNavigation: { brand: 'Ignored' } },
    { id: 'b', name: 'Ignored', theme: {}, navigation: null, publishedNavigation: { brand: 'Fern Co' } },
  ];
  await backfillStoreHandles();
  expect(assigned()).toEqual([['a', 'harbor-books'], ['b', 'fern-co']]);
  expect(db.store.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ navigation: true, publishedNavigation: true }) }));
});

test('suffixes -2, -3 past handles and redirects already taken', async () => {
  existing = ['cedar'];
  (db.storeHandleRedirect.findMany as jest.Mock).mockImplementation((args: FindArgs) =>
    Promise.resolve(args.where.handle && args.where.handle.in.includes('cedar-2') ? [{ handle: 'cedar-2' }] : []));
  pending = [{ id: 'a', name: 'Cedar', theme: {} }, { id: 'b', name: 'Cedar', theme: {} }];
  await backfillStoreHandles();
  expect(assigned()).toEqual([['a', 'cedar-3'], ['b', 'cedar-4']]);
});

test('runs under a global lock in one transaction', async () => {
  pending = [{ id: 'a', name: 'Cedar', theme: {} }];
  await backfillStoreHandles();
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  const [strings, key] = (db.$executeRaw as jest.Mock).mock.calls[0];
  expect((strings as string[]).join('$1')).toBe('SELECT pg_advisory_xact_lock(hashtext($1))');
  expect(key).toBe('store-handle-backfill');
});

test('is a no-op on a second run', async () => {
  pending = [];
  await expect(backfillStoreHandles()).resolves.toEqual({ assigned: 0 });
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(db.store.updateMany).not.toHaveBeenCalled();
});

test('retries when a new store takes a chosen handle at the same time', async () => {
  pending = [{ id: 'a', name: 'Cedar', theme: {} }];
  db.store.updateMany.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }));
  await expect(backfillStoreHandles()).resolves.toEqual({ assigned: 1 });
  expect(db.$transaction).toHaveBeenCalledTimes(2);
});

describe('backfillFirstPublishedAt', () => {
  test('copies publishedAt into firstPublishedAt only where it is missing', async () => {
    (db.$executeRaw as jest.Mock).mockResolvedValue(4);
    await expect(backfillFirstPublishedAt()).resolves.toEqual({ updated: 4 });
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = (db.$executeRaw as jest.Mock).mock.calls[0];
    expect((strings as string[]).join('?').replace(/\s+/g, ' ').trim()).toBe(
      'UPDATE "Store" SET "firstPublishedAt" = "publishedAt" WHERE "firstPublishedAt" IS NULL AND "publishedAt" IS NOT NULL');
    expect(values).toEqual([]);
  });

  test('is a no-op on a second run', async () => {
    (db.$executeRaw as jest.Mock).mockResolvedValue(0);
    await expect(backfillFirstPublishedAt()).resolves.toEqual({ updated: 0 });
  });
});
