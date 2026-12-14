import { prisma } from '@/lib/db/prisma';
import { slugifyHandle } from '@/lib/stores/handle';
import { firstStoreOrder } from '@/lib/stores/queries';
import { handleNameOf, handleNameSelect, isUniqueViolation, lockKey, pickFreeHandle } from '@/lib/stores/create';

const BACKFILL_LOCK = 'store-handle-backfill';
const ATTEMPTS = 3;
// One transaction for every store without a handle; allow far more than the default 5 seconds.
const TRANSACTION_TIMEOUT_MS = 5 * 60 * 1000;

// Gives every store without a handle one from its name (handleNameOf: theme.brandName, the navigation brands,
// name, else 'my-store'), made unique with -2, -3… Idempotent; server instances starting together take turns
// on a global lock.
export async function backfillStoreHandles(): Promise<{ assigned: number }> {
  if (await prisma.store.count({ where: { handle: null } }) === 0) return { assigned: 0 };
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockKey(tx, BACKFILL_LOCK);
        const stores = await tx.store.findMany({
          where: { handle: null }, orderBy: firstStoreOrder, select: { id: true, ...handleNameSelect },
        });
        const given = new Set<string>();
        let assigned = 0;
        for (const store of stores) {
          const handle = await pickFreeHandle(tx, slugifyHandle(handleNameOf(store)), given);
          const { count } = await tx.store.updateMany({ where: { id: store.id, handle: null }, data: { handle } });
          given.add(handle);
          assigned += count;
        }
        return { assigned };
      }, { timeout: TRANSACTION_TIMEOUT_MS, maxWait: TRANSACTION_TIMEOUT_MS });
    } catch (error) {
      // A new store took a chosen handle while this ran; choose again.
      if (!isUniqueViolation(error) || attempt >= ATTEMPTS) throw error;
    }
  }
}

// Stores published before firstPublishedAt existed take their publish time as their first. Idempotent: a
// store that already has firstPublishedAt keeps it.
export async function backfillFirstPublishedAt(): Promise<{ updated: number }> {
  const updated = await prisma.$executeRaw`
    UPDATE "Store" SET "firstPublishedAt" = "publishedAt"
    WHERE "firstPublishedAt" IS NULL AND "publishedAt" IS NOT NULL`;
  return { updated };
}
