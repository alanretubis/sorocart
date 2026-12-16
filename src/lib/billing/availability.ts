import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { canPublish, loadStoreBilling } from '@/lib/billing/status';

export { STORE_UNAVAILABLE } from '@/lib/billing/unavailableCopy';

// Whether shoppers can use the store at `now`: not while its owner's plan is unpaid past grace or the account is suspended.
export async function storeAvailable(storeId: string, now: Date, db: Prisma.TransactionClient = prisma): Promise<boolean> {
  return canPublish((await loadStoreBilling(storeId, now, db)).status);
}
