import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { prepareAcceptance, prepareFunding, submitAcceptance, submitFunding } from '@/lib/escrow/held';
import { getOrderPayment } from '@/lib/shopper/orderPayment';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';
// The network takes a few seconds per step, and an acceptance also pays the store.
export const maxDuration = 120;

// Paying a held order and accepting its delivery, only for the shopper who placed it (404 for everyone else). Each takes
// two calls: one prepares the transaction, the other sends it once the shopper's wallet has signed it.
export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: raw } = await params;
  requireOrigin(request);
  const body = await readJson(request, 64 * 1024);
  const storeId = await publishedStoreId(body.store);
  const session = await getShopperSession(request);
  const number = /^[0-9]{1,9}$/.test(raw) ? Number(raw) : 0;
  if (!session || session.account.storeId !== storeId || number < 1) throw new ApiError(404, 'Order not found');
  const key = { accountId: session.accountId, storeId, number };
  switch (body.action) {
    case 'prepare-payment': return NextResponse.json({ prepared: await prepareFunding(key, body.address) });
    case 'prepare-acceptance': return NextResponse.json({ prepared: await prepareAcceptance(key) });
    case 'pay': await submitFunding(key, body.transaction); break;
    case 'accept': await submitAcceptance(key, body.transaction); break;
    default: throw new ApiError(400, 'Choose what to do.');
  }
  return NextResponse.json({ payment: await getOrderPayment(key.accountId, storeId, number) });
});
