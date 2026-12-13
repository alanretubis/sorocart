import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { proposeResolution } from '@/lib/issues/store';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const wallet = await requireOwnerSession(request);
  const input = await readJson(request, 4096);
  const { storeId } = await resolveOwnedStore(wallet, bodyStoreId(request, input));
  const number = ownerOrderNumber(orderNumberParam);
  return NextResponse.json(await proposeResolution({ storeId, number }, { outcome: input.outcome, body: input.body }, new Date()));
});
