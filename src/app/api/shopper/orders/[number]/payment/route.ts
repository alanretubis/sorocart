import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { confirmOrderPayment, getOrderPayment } from '@/lib/shopper/orderPayment';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// How to pay this order, and whether it has been paid. Only for the shopper who placed it; everyone
// else (another shopper, another store, a signed-out visitor, an unknown number) gets the same 404.
export const GET = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const session = await getShopperSession(request);
  const number = /^[0-9]{1,9}$/.test(orderNumberParam) ? Number(orderNumberParam) : 0;
  if (!session || session.account.storeId !== storeId || number < 1) throw new ApiError(404, 'Order not found');
  const payment = await getOrderPayment(session.accountId, storeId, number);
  if (!payment) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ payment });
});

// The Freighter shortcut: the shopper reports the hash of the payment they just sent. The hash is only a
// lookup key; the transaction itself is checked on Horizon before anything changes.
export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  requireOrigin(request);
  const body = await readJson(request, 4096);
  const storeId = await publishedStoreId(body.store);
  const session = await getShopperSession(request);
  const number = /^[0-9]{1,9}$/.test(orderNumberParam) ? Number(orderNumberParam) : 0;
  if (!session || session.account.storeId !== storeId || number < 1) throw new ApiError(404, 'Order not found');
  const txHash = typeof body.txHash === 'string' ? body.txHash.toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(txHash)) throw new ApiError(400, 'Invalid transaction');
  const payment = await confirmOrderPayment(session.accountId, storeId, number, txHash);
  if (!payment) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ payment });
});
