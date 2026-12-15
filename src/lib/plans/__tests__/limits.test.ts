/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { loadAccountBilling } from '@/lib/billing/status';
import { PLAN_SEED } from '@/lib/plans/catalog';
import { assertPlanRoom, assertStorageRoom, planTakesOrder, readPlans } from '@/lib/plans/limits';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  accountPlan: { findMany: jest.fn(), createMany: jest.fn() }, store: { count: jest.fn(), findUniqueOrThrow: jest.fn() },
  product: { count: jest.fn() }, order: { count: jest.fn() }, storeUpload: { aggregate: jest.fn() }, $executeRaw: jest.fn(),
} }));
jest.mock('@/lib/billing/status', () => ({ loadAccountBilling: jest.fn() }));

const db = jest.mocked(prisma, { shallow: false });
const NOW = new Date('2030-03-15T10:00:00.000Z');
const rows = PLAN_SEED.map(({ key, name, priceCents, limits }) => ({
  key, name, priceCents, storeLimit: limits.stores, productLimit: limits.products, orderLimit: limits.ordersPerMonth, storageMb: limits.storageMb,
}));
const onPlan = (plan: string | null) => jest.mocked(loadAccountBilling).mockResolvedValue({ plan } as never);

beforeEach(() => {
  jest.resetAllMocks();
  db.accountPlan.findMany.mockResolvedValue(rows);
  db.store.findUniqueOrThrow.mockResolvedValue({ userId: 'u1' } as never);
});

test('the approved plan table', () => {
  expect(rows).toEqual([
    { key: 'FREE', name: 'Free', priceCents: 0, storeLimit: 1, productLimit: 10, orderLimit: 30, storageMb: 100 },
    { key: 'STANDARD', name: 'Standard', priceCents: 900, storeLimit: 3, productLimit: 100, orderLimit: 300, storageMb: 1024 },
    { key: 'PREMIUM', name: 'Premium', priceCents: 2900, storeLimit: 10, productLimit: 1000, orderLimit: 3000, storageMb: 2048 },
  ]);
});

test('an empty plans table is filled once; a changed row wins over the seed', async () => {
  db.accountPlan.findMany.mockResolvedValueOnce([]).mockResolvedValue([...rows].reverse().map((r) => (r.key === 'FREE' ? { ...r, productLimit: 12 } : r)));
  const plans = await readPlans();
  expect(db.accountPlan.createMany).toHaveBeenCalledWith({ data: rows, skipDuplicates: true });
  expect(plans.map((p) => p.key)).toEqual(['FREE', 'STANDARD', 'PREMIUM']);
  expect(plans[0].limits.products).toBe(12);
});

test('the last product fits and the next is refused with an upgrade prompt', async () => {
  onPlan('FREE');
  db.product.count.mockResolvedValue(9);
  await expect(assertPlanRoom(prisma, 'u1', 'products', NOW)).resolves.toBe(true);
  db.product.count.mockResolvedValue(10);
  await expect(assertPlanRoom(prisma, 'u1', 'products', NOW)).rejects.toMatchObject({
    status: 409, code: 'plan_limit', message: 'Your Free plan includes 10 products. Upgrade your plan to add more.',
  });
  expect(db.product.count).toHaveBeenCalledWith({ where: { store: { userId: 'u1' } } });
});

test('stores are limited per plan', async () => {
  onPlan('FREE');
  db.store.count.mockResolvedValue(1);
  await expect(assertPlanRoom(prisma, 'u1', 'stores', NOW)).rejects.toMatchObject({ message: 'Your Free plan includes 1 store. Upgrade your plan to add more.' });
  onPlan('STANDARD');
  await expect(assertPlanRoom(prisma, 'u1', 'stores', NOW)).resolves.toBe(true);
});

test('no limit applies when plans are not in use', async () => {
  onPlan(null);
  await expect(assertPlanRoom(prisma, 'u1', 'products', NOW)).resolves.toBe(false);
  await expect(planTakesOrder(prisma, 's1', NOW)).resolves.toBe(true);
  expect(db.$executeRaw).not.toHaveBeenCalled();
});

test("orders count from the month's first day in UTC, across the account's stores, under its lock", async () => {
  onPlan('FREE');
  db.order.count.mockResolvedValue(29);
  await expect(planTakesOrder(prisma, 's1', NOW)).resolves.toBe(true);
  expect(db.order.count).toHaveBeenCalledWith({ where: { store: { userId: 'u1' }, createdAt: { gte: new Date('2030-03-01T00:00:00.000Z') } } });
  expect(db.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(db.order.count.mock.invocationCallOrder[0]);
  db.order.count.mockResolvedValue(30);
  await expect(planTakesOrder(prisma, 's1', NOW)).resolves.toBe(false);
});

test('a file fits up to the exact storage limit, and without plans the largest plan counts', async () => {
  const MB = 1024 * 1024;
  onPlan('FREE');
  db.storeUpload.aggregate.mockResolvedValue({ _sum: { size: 99 * MB } } as never);
  await expect(assertStorageRoom(db, 'u1', MB, NOW)).resolves.toBeUndefined();
  await expect(assertStorageRoom(db, 'u1', MB + 1, NOW)).rejects.toMatchObject({
    status: 409, code: 'plan_limit', message: 'Your Free plan includes 100 MB of file storage. Delete some pictures or upgrade your plan to add more.',
  });
  onPlan(null);
  await expect(assertStorageRoom(db, 'u1', MB + 1, NOW)).resolves.toBeUndefined();
  db.storeUpload.aggregate.mockResolvedValue({ _sum: { size: 2048 * MB } } as never);
  await expect(assertStorageRoom(db, 'u1', 1, NOW)).rejects.toMatchObject({ message: 'Your account can store 2 GB of files. Delete some pictures to add more.' });
});
