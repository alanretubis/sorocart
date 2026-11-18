import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { checkDiscount } from '@/lib/shopper/checkout';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Checks a code against the signed-in shopper's cart without taking a use. The answer carries only the amounts.
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 1024);
  const storeId = await publishedStoreId(body.store);
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to use a discount code.');
  return NextResponse.json(await checkDiscount(session.accountId, storeId, body.code));
});
