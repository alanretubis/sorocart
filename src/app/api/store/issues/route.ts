import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { ownerIssueCounts } from '@/lib/issues/store';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json(await ownerIssueCounts(publicKey, new Date()));
});
