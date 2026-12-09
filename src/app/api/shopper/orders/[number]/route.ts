import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { getOrderView } from '@/lib/shopper/checkout';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Another shopper's order, another store's order and an unknown number all look the same: not found.
export const GET = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId || !/^[0-9]{1,9}$/.test(orderNumberParam)) throw new ApiError(404, 'Order not found');
  const order = await getOrderView(session.accountId, storeId, Number(orderNumberParam));
  if (!order) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ order });
});
