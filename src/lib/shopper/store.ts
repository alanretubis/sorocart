import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';

// Shoppers only ever deal with published stores.
export async function publishedStoreId(publicKey: unknown): Promise<string> {
  if (typeof publicKey !== 'string' || publicKey.length === 0 || publicKey.length > 128) throw new ApiError(404, 'Store not found');
  const store = await prisma.store.findFirst({ where: { user: { publicKey }, publishedAt: { not: null } }, select: { id: true } });
  if (!store) throw new ApiError(404, 'Store not found');
  return store.id;
}
