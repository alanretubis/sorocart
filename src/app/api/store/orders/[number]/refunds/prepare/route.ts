import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireWallet } from '@/lib/auth/requireWallet';
import { bodyStoreId, requireOwner, resolveOwnedStore } from '@/lib/auth/session';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { prepareOwnerRefund } from '@/lib/refunds/store';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ number: string }> };
const prepare = apiRoute(async (request: Request, { params }: Context) => {
  const { number: orderNumberParam } = await params;
  const owner = await requireOwner(request);
  const input = await readJson(request, 4096);
  const { storeId } = await resolveOwnedStore(owner, bodyStoreId(request, input));
  // The owner signs the refund with the account's wallet.
  requireWallet(owner);
  return NextResponse.json({ details: await prepareOwnerRefund({ storeId, number: ownerOrderNumber(orderNumberParam) }, input.originalPaymentTxHash) });
});
export async function POST(request: Request, context: Context) {
  const res = await prepare(request, context);
  if (res.status === 429) res.headers.set('Retry-After', '5');
  return res;
}
