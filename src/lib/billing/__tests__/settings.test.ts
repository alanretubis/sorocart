/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings } from '@/lib/billing/settings';
import { maxStoresPerOwner } from '@/lib/stores/queries';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    platformBillingSettings: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), createMany: jest.fn() },
  },
}));

const db = jest.mocked(prisma, { shallow: false });
type Row = { id: string; storeLimit: number; firstStore: 'FREE' | 'TRIAL'; trialDays: number; graceDays: number; billingAddress: string | null };
type CreateArgs = { data: Array<{ id: string; storeLimit: number }>; skipDuplicates?: boolean };
let stored: Row | null;

// An in-memory single row that applies the schema defaults, like the database.
const pick = (row: Row | null) => (row ? {
  storeLimit: row.storeLimit, firstStore: row.firstStore, trialDays: row.trialDays, graceDays: row.graceDays, billingAddress: row.billingAddress,
} : null);

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.MAX_STORES_PER_OWNER;
  stored = null;
  db.platformBillingSettings.findUnique.mockImplementation((() => Promise.resolve(pick(stored))) as never);
  db.platformBillingSettings.findUniqueOrThrow.mockImplementation((() => {
    if (!stored) return Promise.reject(new Error('not found'));
    return Promise.resolve(pick(stored));
  }) as never);
  db.platformBillingSettings.createMany.mockImplementation(((args: CreateArgs) => {
    if (stored) {
      if (args.skipDuplicates) return Promise.resolve({ count: 0 });
      return Promise.reject(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }));
    }
    const [data] = args.data;
    stored = { firstStore: 'FREE', trialDays: 14, graceDays: 7, billingAddress: null, ...data };
    return Promise.resolve({ count: 1 });
  }) as never);
});

const DEFAULTS = { firstStore: 'FREE', trialDays: 14, graceDays: 7, billingAddress: null };

describe('readBillingSettings', () => {
  test('creates the single row on first read, seeding the store limit from MAX_STORES_PER_OWNER', async () => {
    process.env.MAX_STORES_PER_OWNER = '3';
    await expect(readBillingSettings()).resolves.toEqual({ storeLimit: 3, ...DEFAULTS });
    expect(db.platformBillingSettings.createMany).toHaveBeenCalledWith({
      data: [{ id: 'default', storeLimit: 3 }], skipDuplicates: true,
    });
  });

  test.each([[undefined], ['0'], ['-1'], ['abc'], [''], ['2.5']])('MAX_STORES_PER_OWNER=%p seeds a store limit of 1', async (value) => {
    if (value !== undefined) process.env.MAX_STORES_PER_OWNER = value;
    await expect(readBillingSettings()).resolves.toEqual({ storeLimit: 1, ...DEFAULTS });
  });

  test('returns the stored row afterwards even when the env changes', async () => {
    process.env.MAX_STORES_PER_OWNER = '3';
    await readBillingSettings();
    process.env.MAX_STORES_PER_OWNER = '5';
    await expect(readBillingSettings()).resolves.toEqual({ storeLimit: 3, ...DEFAULTS });
    delete process.env.MAX_STORES_PER_OWNER;
    await expect(readBillingSettings()).resolves.toEqual({ storeLimit: 3, ...DEFAULTS });
    expect(db.platformBillingSettings.createMany).toHaveBeenCalledTimes(1);
  });

  test('returns saved admin values as they are', async () => {
    stored = { id: 'default', storeLimit: 4, firstStore: 'TRIAL', trialDays: 30, graceDays: 3, billingAddress: 'GADDRESS' };
    await expect(readBillingSettings()).resolves.toEqual({
      storeLimit: 4, firstStore: 'TRIAL', trialDays: 30, graceDays: 3, billingAddress: 'GADDRESS',
    });
    expect(db.platformBillingSettings.createMany).not.toHaveBeenCalled();
  });

  test('when another request creates the row first, returns that row', async () => {
    process.env.MAX_STORES_PER_OWNER = '3';
    // This read sees no row; the other request inserts before this one does.
    db.platformBillingSettings.findUnique.mockImplementationOnce((() => {
      stored = { id: 'default', storeLimit: 2, ...DEFAULTS } as Row;
      return Promise.resolve(null);
    }) as never);
    await expect(readBillingSettings()).resolves.toEqual({ storeLimit: 2, ...DEFAULTS });
  });

  test('reads and creates through the given transaction client', async () => {
    const tx = {
      platformBillingSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ storeLimit: 1, ...DEFAULTS }),
      },
    } as unknown as Prisma.TransactionClient;
    await expect(readBillingSettings(tx)).resolves.toEqual({ storeLimit: 1, ...DEFAULTS });
    expect(db.platformBillingSettings.findUnique).not.toHaveBeenCalled();
    expect(db.platformBillingSettings.createMany).not.toHaveBeenCalled();
  });
});

describe('maxStoresPerOwner', () => {
  test('is the settings store limit', async () => {
    stored = { id: 'default', storeLimit: 4, ...DEFAULTS } as Row;
    process.env.MAX_STORES_PER_OWNER = '9';
    await expect(maxStoresPerOwner()).resolves.toBe(4);
  });

  test('reads through the given transaction client', async () => {
    const findUnique = jest.fn().mockResolvedValue({ storeLimit: 6, ...DEFAULTS });
    const tx = { platformBillingSettings: { findUnique } } as unknown as Prisma.TransactionClient;
    await expect(maxStoresPerOwner(tx)).resolves.toBe(6);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'default' } }));
  });
});
