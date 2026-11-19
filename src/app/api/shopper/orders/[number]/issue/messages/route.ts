import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { shopperMessage } from '@/lib/issues/store';
import { shopperIssueKey } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request, { params }: { params: { number: string } }) => {
  requireOrigin(request);
  const input = await readJson(request, 4096);
  const key = await shopperIssueKey(request, input.store, params.number);
  return NextResponse.json(await shopperMessage(key, input.body, new Date()));
});
