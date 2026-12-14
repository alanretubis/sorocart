import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { canPublish, loadStoreBilling } from '@/lib/billing/status';

export { STORE_UNAVAILABLE } from '@/lib/billing/unavailableCopy';

// Whether the policy in effect at `now` is REQUIRED: one small read (the same rows and order as
// currentBillingPolicy), so stores outside REQUIRED keep their old path.
export async function billingRequiredAt(now: Date, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  const policy = await db.platformBillingPolicy.findFirst({
    where: { canceledAt: null, effectiveAt: { lte: now } },
    orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
    select: { mode: true },
  });
  return policy?.mode === 'REQUIRED';
}

// Whether shoppers can use the store at `now`: every status but UNAVAILABLE. The store's billing is loaded only
// under REQUIRED.
export async function storeAvailable(storeId: string, now: Date, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  if (!(await billingRequiredAt(now, db))) return true;
  return canPublish((await loadStoreBilling(storeId, now, db)).status);
}
