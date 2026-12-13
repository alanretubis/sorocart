import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId } from '@/lib/auth/session';
import { readStatements } from '@/lib/platformAdmin/statements';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await readStatements(new URL(request.url).searchParams, storeId));
});
