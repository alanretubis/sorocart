import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { resolveStoreKey, type StoreRef } from '@/lib/stores/queries';
import { STORE_UNAVAILABLE, storeAvailable } from '@/lib/billing/availability';
import { nowForRequest } from '@/lib/billing/status';

// Shoppers only ever deal with published stores. `key` is the store the client sent: its handle (an old
// handle follows its redirect), or for older clients the owner's wallet, which means the first store.
export async function publishedStoreRef(key: unknown): Promise<StoreRef> {
  const ref = await resolveStoreKey(key);
  const store = ref && await prisma.store.findFirst({ where: { id: ref.id, publishedAt: { not: null } }, select: { id: true } });
  if (!ref || !store) throw new ApiError(404, 'Store not found');
  return ref;
}

export async function publishedStoreId(key: unknown): Promise<string> {
  return (await publishedStoreRef(key)).id;
}

// The published store for a new order or a cart addition: refused with 403 while the store is unavailable.
// Existing orders, lookups, refunds and issues use publishedStoreId and keep working.
export async function orderableStoreId(key: unknown, request: Request): Promise<string> {
  const storeId = await publishedStoreId(key);
  if (!(await storeAvailable(storeId, nowForRequest(request)))) throw new ApiError(403, STORE_UNAVAILABLE);
  return storeId;
}
