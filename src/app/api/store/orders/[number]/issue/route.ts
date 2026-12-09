import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { readOwnerIssues } from '@/lib/issues/store';
import { ownerOrderNumber, pollOptions } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const publicKey = await requireStoreOwner(request);
  const number = ownerOrderNumber(orderNumberParam);
  return NextResponse.json(await readOwnerIssues({ publicKey, number }, new Date(), pollOptions(request)));
});
