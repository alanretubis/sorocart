import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId } from '@/lib/auth/session';
import { listOwnerOrders } from '@/lib/ownerOrders';

export const dynamic = 'force-dynamic';

// The orders of one store owned by the account signed in on this request, and no other.
export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  // An account with no store yet has no orders.
  if (storeId === null) return NextResponse.json({ orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0 });
  return NextResponse.json(await listOwnerOrders(storeId));
});
