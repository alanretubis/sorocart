import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { nowForRequest } from '@/lib/billing/status';
import { keepPlan, moveDown, readPlanView, startTrial } from '@/lib/plans/account';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  return NextResponse.json(await readPlanView(owner.userId, nowForRequest(request)));
});

// { action: 'trial' | 'move-down' | 'keep', plan? }. Upgrades and renewals go through ./pay.
export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const body = await readJson(request, 1024);
  const now = nowForRequest(request);
  if (body.action === 'trial') await startTrial(userId, now);
  else if (body.action === 'move-down') await moveDown(userId, body.plan, now);
  else if (body.action === 'keep') await keepPlan(userId, now);
  else throw new ApiError(400, 'Choose a plan change.');
  return NextResponse.json(await readPlanView(userId, now));
});
