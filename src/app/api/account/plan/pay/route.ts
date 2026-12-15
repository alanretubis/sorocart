import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { nowForRequest } from '@/lib/billing/status';
import { preparePayment } from '@/lib/plans/account';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const body = await readJson(request, 1024);
  return NextResponse.json(await preparePayment(userId, body.plan, nowForRequest(request)));
});
