import { prisma } from '@/lib/db/prisma';
import { slugifyHandle } from '@/lib/stores/handle';
import { firstStoreOrder } from '@/lib/stores/queries';
import { isUniqueViolation } from '@/lib/db/uniqueViolation';
import { handleNameOf, handleNameSelect, lockKey, pickFreeHandle } from '@/lib/stores/create';

const BACKFILL_LOCK = 'store-handle-backfill';
// A store kept only for its records after its owner deleted the account must not get an address back.
const NEEDS_HANDLE = { handle: null, deletedAt: null };
const ATTEMPTS = 3;
// One transaction for every store without a handle; allow far more than the default 5 seconds.
const TRANSACTION_TIMEOUT_MS = 5 * 60 * 1000;

// Gives every store without a handle one from its name (handleNameOf: theme.brandName, the navigation brands,
// name, else 'my-store'), made unique with -2, -3… Idempotent; server instances starting together take turns
// on a global lock.
export async function backfillStoreHandles(): Promise<{ assigned: number }> {
  if (await prisma.store.count({ where: NEEDS_HANDLE }) === 0) return { assigned: 0 };
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockKey(tx, BACKFILL_LOCK);
        const stores = await tx.store.findMany({
          where: NEEDS_HANDLE, orderBy: firstStoreOrder, select: { id: true, ...handleNameSelect },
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
