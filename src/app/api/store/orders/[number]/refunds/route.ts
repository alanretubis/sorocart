import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireWallet } from '@/lib/auth/requireWallet';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveOwnedStore } from '@/lib/auth/session';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { readOwnerRefunds, recordOwnerRefund } from '@/lib/refunds/store';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ number: string }> };
export const GET = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  const number = ownerOrderNumber(orderNumberParam);
  // An account with no store yet has no orders.
  if (storeId === null) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ refunds: await readOwnerRefunds({ storeId, number }) });
});
const record = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const owner = await requireOwner(request);
  const input = await readJson(request, 4096);
  const { storeId } = await resolveOwnedStore(owner, bodyStoreId(request, input));
  // The refund is recorded as made by the account's wallet, which sent it on Stellar.
  const wallet = requireWallet(owner);
  const result = await recordOwnerRefund({ storeId, wallet, number: ownerOrderNumber(orderNumberParam) }, {
    originalPaymentTxHash: input.originalPaymentTxHash, amount: input.amount, txHash: input.txHash,
  });
  return NextResponse.json({ refunds: result.refunds }, { status: result.created ? 201 : 200 });
});
export async function POST(request: Request, context: Context) {
  const res = await record(request, context);
  if (res.status === 429) res.headers.set('Retry-After', '5');
  return res;
}
