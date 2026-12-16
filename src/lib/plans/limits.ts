import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { lockKey } from '@/lib/db/lockKey';
import { ApiError } from '@/lib/auth/http';
import { readBillingSettings } from '@/lib/billing/settings';
import { loadAccountBilling } from '@/lib/billing/status';
import { PLAN_SEED, formatStorage, isPlanKey, planRank, type Plan, type PlanKey } from '@/lib/plans/catalog';
import type { AccountUsage } from '@/lib/plans/status';

type Db = Prisma.TransactionClient;

// The error code the owner's pages turn into an upgrade prompt.
export const PLAN_LIMIT = 'plan_limit';

// The plans table, filled on first read. Afterwards the table wins over the seed.
export async function readPlans(db: Db = prisma): Promise<Plan[]> {
  let rows = await db.accountPlan.findMany();
  if (rows.length < PLAN_SEED.length) {
    await db.accountPlan.createMany({
      data: PLAN_SEED.map(({ key, name, priceCents, limits }) => ({
        key, name, priceCents, storeLimit: limits.stores, productLimit: limits.products, orderLimit: limits.ordersPerMonth, storageMb: limits.storageMb,
      })),
      skipDuplicates: true,
    });
    rows = await db.accountPlan.findMany();
  }
  return rows
    .flatMap((r) => (isPlanKey(r.key) ? [{
      key: r.key, name: r.name, priceCents: r.priceCents,
      limits: { stores: r.storeLimit, products: r.productLimit, ordersPerMonth: r.orderLimit, storageMb: r.storageMb },
    }] : []))
    .sort((a, b) => planRank(a.key) - planRank(b.key));
}

export async function readPlan(key: PlanKey, db: Db = prisma): Promise<Plan> {
  const plan = (await readPlans(db)).find((p) => p.key === key);
  if (!plan) throw new Error(`Plan ${key} is missing`);
  return plan;
}

export const monthStart = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

const countOrders = (db: Db, userId: string, now: Date) =>
  db.order.count({ where: { store: { userId }, createdAt: { gte: monthStart(now) } } });

const MB = 1024 * 1024;

// Uploads under way count too, with the size they asked for.
async function storedBytes(db: Db, userId: string): Promise<number> {
  return (await db.storeUpload.aggregate({ where: { store: { userId }, deletedAt: null }, _sum: { size: true } }))._sum.size ?? 0;
}

// Refuses a file that would pass the account's storage. The caller holds the account's lock (lockKey). Without a plan in
// use, the largest plan's storage is the ceiling.
export async function assertStorageRoom(tx: Db, userId: string, bytes: number, now: Date): Promise<void> {
  const { plan: key } = await loadAccountBilling(userId, now, tx);
  const plan = await readPlan(key ?? 'PREMIUM', tx);
  if (await storedBytes(tx, userId) + bytes <= plan.limits.storageMb * MB) return;
  const room = formatStorage(plan.limits.storageMb);
  throw new ApiError(409, key
    ? `Your ${plan.name} plan includes ${room} of file storage. Delete some pictures${key === 'PREMIUM' ? '' : ' or upgrade your plan'} to add more.`
    : `Your account can store ${room} of files. Delete some pictures to add more.`, PLAN_LIMIT);
}

export async function readUsage(userId: string, now: Date, db: Db = prisma): Promise<AccountUsage> {
  const [stores, products, ordersPerMonth, storage] = await Promise.all([
    db.store.count({ where: { userId } }),
    db.product.count({ where: { store: { userId } } }),
    countOrders(db, userId, now),
    storedBytes(db, userId),
  ]);
  // Rounded up to a tenth, so a small file never shows as nothing.
  return { stores, products, ordersPerMonth, storageMb: Math.ceil((storage / MB) * 10) / 10 };
}

export const STORE_LIMIT_MESSAGE = 'You have reached the store limit for your account.';

function limitMessage(plan: Plan, what: 'stores' | 'products'): string {
  const limit = plan.limits[what];
  return `Your ${plan.name} plan includes ${limit} ${limit === 1 ? what.slice(0, -1) : what}. Upgrade your plan to add more.`;
}

// Refuses one more store or product past the account's plan. The caller holds the account's lock (lockKey). Returns
// false when no plan applies, so the caller's own limit counts.
export async function assertPlanRoom(tx: Db, userId: string, what: 'stores' | 'products', now: Date): Promise<boolean> {
  const { plan: key } = await loadAccountBilling(userId, now, tx);
  if (!key) return false;
  const plan = await readPlan(key, tx);
  const used = what === 'stores' ? await tx.store.count({ where: { userId } }) : await tx.product.count({ where: { store: { userId } } });
  const limit = plan.limits[what];
  if (used >= limit) throw new ApiError(409, limitMessage(plan, what), PLAN_LIMIT);
  return true;
}

// Whether the store's owner can take one more order this month. Under a plan it locks the account until the
// transaction ends, so two checkouts cannot both take the last one; otherwise it locks nothing.
export async function planTakesOrder(tx: Db, storeId: string, now: Date): Promise<boolean> {
  const { userId } = await tx.store.findUniqueOrThrow({ where: { id: storeId }, select: { userId: true } });
  const { plan: key } = await loadAccountBilling(userId, now, tx);
  if (!key) return true;
  await lockKey(tx, userId);
  return await countOrders(tx, userId, now) < (await readPlan(key, tx)).limits.ordersPerMonth;
}

// The number of stores the account may have, and what to say at the limit: its plan's, or the admin's store limit
// when no plan applies.
export async function storeLimitOf(userId: string, now: Date): Promise<{ limit: number; message: string }> {
  const { plan: key } = await loadAccountBilling(userId, now);
  if (!key) return { limit: (await readBillingSettings()).storeLimit, message: STORE_LIMIT_MESSAGE };
  const plan = await readPlan(key);
  return { limit: plan.limits.stores, message: limitMessage(plan, 'stores') };
}
