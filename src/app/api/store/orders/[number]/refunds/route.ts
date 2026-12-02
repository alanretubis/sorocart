import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { readOwnerRefunds, recordOwnerRefund } from '@/lib/refunds/store';

export const dynamic = 'force-dynamic';
type Context = { params: { number: string } };
export const GET = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json({ refunds: await readOwnerRefunds({ publicKey, number: ownerOrderNumber(params.number) }) });
});
const record = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  const input = await readJson(request, 4096);
  const result = await recordOwnerRefund({ publicKey, number: ownerOrderNumber(params.number) }, {
    originalPaymentTxHash: input.originalPaymentTxHash, amount: input.amount, txHash: input.txHash,
  });
  return NextResponse.json({ refunds: result.refunds }, { status: result.created ? 201 : 200 });
});
export async function POST(request: Request, context: Context) {
  const res = await record(request, context);
  if (res.status === 429) res.headers.set('Retry-After', '5');
  return res;
}
