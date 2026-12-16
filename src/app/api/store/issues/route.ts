import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId } from '@/lib/auth/session';
import { ownerIssueCounts } from '@/lib/issues/store';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  // An account with no store yet has no issues.
  if (storeId === null) return NextResponse.json({ unread: 0, open: 0 });
  return NextResponse.json(await ownerIssueCounts(storeId, new Date()));
});
