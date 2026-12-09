import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { prepareOwnerRefund } from '@/lib/refunds/store';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ number: string }> };
const prepare = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const publicKey = await requireStoreOwner(request);
  const input = await readJson(request, 4096);
  return NextResponse.json({ details: await prepareOwnerRefund({ publicKey, number: ownerOrderNumber(orderNumberParam) }, input.originalPaymentTxHash) });
});
export async function POST(request: Request, context: Context) {
  const res = await prepare(request, context);
  if (res.status === 429) res.headers.set('Retry-After', '5');
  return res;
}
