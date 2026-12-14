import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { readOwnerRefunds, recordOwnerRefund } from '@/lib/refunds/store';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ number: string }> };
export const GET = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const { storeId, wallet } = await ownedStoreIfAny(request, queryStoreId(request));
  const number = ownerOrderNumber(orderNumberParam);
  // A wallet with no store yet has no orders.
  if (storeId === null) throw new ApiError(404, 'Order not found');
  return NextResponse.json({ refunds: await readOwnerRefunds({ storeId, wallet, number }) });
});
const record = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const owner = await requireOwnerSession(request);
  const input = await readJson(request, 4096);
  const { storeId, wallet } = await resolveOwnedStore(owner, bodyStoreId(request, input));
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
