import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { nowForRequest } from '@/lib/billing/status';
import { confirmPayment } from '@/lib/plans/account';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const body = await readJson(request, 1024);
  const result = await confirmPayment(userId, body.invoiceId, body.txHash, nowForRequest(request));
  return NextResponse.json({ result }, { status: result === 'paid' ? 200 : 202 });
});
