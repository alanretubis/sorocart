import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { proposeResolution } from '@/lib/issues/store';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request, { params }: { params: { number: string } }) => {
  const publicKey = await requireStoreOwner(request);
  const number = ownerOrderNumber(params.number);
  const input = await readJson(request, 4096);
  return NextResponse.json(await proposeResolution({ publicKey, number }, { outcome: input.outcome, body: input.body }, new Date()));
});
