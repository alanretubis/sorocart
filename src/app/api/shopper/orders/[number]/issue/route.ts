import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { openIssue, readShopperIssues } from '@/lib/issues/store';
import { pollOptions, shopperIssueKey } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const key = await shopperIssueKey(request, new URL(request.url).searchParams.get('store'), orderNumberParam);
  return NextResponse.json(await readShopperIssues(key, new Date(), pollOptions(request)));
});

// Only store, reason and body are read; a status, account or author sent with them has no effect.
export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  requireOrigin(request);
  const input = await readJson(request, 4096);
  const key = await shopperIssueKey(request, input.store, orderNumberParam);
  return NextResponse.json(await openIssue(key, { reason: input.reason, body: input.body }, new Date()), { status: 201 });
});
