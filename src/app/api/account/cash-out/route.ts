import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { cashOutWallet, prepareCashOut, quoteCashOut, readCashOuts, sendCashOut } from '@/lib/gaian/cashOut';
import { gaianConfig } from '@/lib/gaian/client';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 90;

// `available` is false where cashing out is not set up, or the account has no wallet of its own.
export const GET = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const config = gaianConfig();
  if (!config || !(await cashOutWallet(userId))) return NextResponse.json({ available: false, cashOuts: [] });
  return NextResponse.json({ available: true, cashOuts: await readCashOuts(config, userId, new Date()) });
});

// { action: 'quote', code, amount }, then { action: 'prepare', id }, then { action: 'send', id, transaction }.
export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const config = gaianConfig();
  if (!config) throw new ApiError(404, 'Cashing out is not available here.');
  const now = new Date();
  const input = await readJson(request, 8192);
  if (input.action === 'quote') {
    await enforceLimit(request, 'checkout', now);
    return NextResponse.json({ quote: await quoteCashOut(config, userId, input as { code: unknown; amount: unknown }) });
  }
  if (input.action === 'prepare') return NextResponse.json({ prepared: await prepareCashOut(config, userId, input.id, now) });
  if (input.action === 'send') return NextResponse.json({ cashOut: await sendCashOut(config, userId, input as { id: unknown; transaction: unknown }, now) });
  throw new ApiError(400, 'Invalid request');
});
