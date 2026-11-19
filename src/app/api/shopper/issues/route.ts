import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { shopperIssueAlert } from '@/lib/issues/store';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Whether any of the signed-in shopper's issues needs a look (My orders badge). Same 401 as the orders list.
export const GET = apiRoute(async (request: Request) => {
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to see your orders.');
  return NextResponse.json({ alert: await shopperIssueAlert(session.accountId, storeId, new Date()) });
});
