import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { resolveStoreKey, type StoreRef } from '@/lib/stores/queries';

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
