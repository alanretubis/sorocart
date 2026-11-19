import { ApiError } from '@/lib/auth/http';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';
import type { ShopperIssueKey } from './store';

// Shared by the shopper issue routes. Another account's order, another store's order, no session and a malformed
// number all look the same: 404.
export async function shopperIssueKey(request: Request, rawStore: unknown, number: string): Promise<ShopperIssueKey> {
  const storeId = await publishedStoreId(rawStore);
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId || !/^[0-9]{1,9}$/.test(number)) throw new ApiError(404, 'Order not found');
  return { accountId: session.accountId, storeId, number: Number(number) };
}

export function ownerOrderNumber(number: string): number {
  const n = /^[0-9]{1,10}$/.test(number) ? Number(number) : 0;
  if (n < 1 || n > 2_147_483_647) throw new ApiError(404, 'Order not found');
  return n;
}

// Only the exact string '1' skips the save.
export function pollOptions(request: Request): { save: boolean } {
  return { save: new URL(request.url).searchParams.get('poll') !== '1' };
}
