import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { getOrderPayment } from '@/lib/shopper/orderPayment';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// How to pay this order, and whether it has been paid. Only for the shopper who placed it; everyone
// else (another shopper, another store, a signed-out visitor, an unknown number) gets the same 404.
export const GET = apiRoute(async (request: Request, { params }: { params: { number: string } }) => {
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const session = await getShopperSession(request);
  const number = /^[0-9]{1,9}$/.test(params.number) ? Number(params.number) : 0;
  if (!session || session.account.storeId !== storeId || number < 1) throw new ApiError(404, 'Order not found');
  const payment = await getOrderPayment(session.accountId, storeId, number);
  if (!payment) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ payment });
});
