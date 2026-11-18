import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { listShopperOrders } from '@/lib/shopper/orderHistory';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// The signed-in shopper's own orders in this store. No session, or one for another store, is a 401.
export const GET = apiRoute(async (request: Request) => {
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to see your orders.');
  return NextResponse.json(await listShopperOrders(session.accountId, storeId));
});
