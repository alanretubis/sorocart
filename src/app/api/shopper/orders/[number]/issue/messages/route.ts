import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { shopperMessage } from '@/lib/issues/store';
import { shopperIssueKey } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  requireOrigin(request);
  const input = await readJson(request, 4096);
  const key = await shopperIssueKey(request, input.store, orderNumberParam);
  return NextResponse.json(await shopperMessage(key, input.body, new Date()));
});
