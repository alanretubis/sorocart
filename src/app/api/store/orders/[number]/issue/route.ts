import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId } from '@/lib/auth/session';
import { readOwnerIssues } from '@/lib/issues/store';
import { ownerOrderNumber, pollOptions } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  const number = ownerOrderNumber(orderNumberParam);
  // An account with no store yet has no orders.
  if (storeId === null) throw new ApiError(404, 'Order not found');
  return NextResponse.json(await readOwnerIssues({ storeId, number }, new Date(), pollOptions(request)));
});
