import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { MESSAGES } from '@/lib/issues/rules';
import { shopperAnswer, type ShopperAnswer } from '@/lib/issues/store';
import { shopperIssueKey } from '@/lib/issues/routeHelpers';

export const dynamic = 'force-dynamic';

const ANSWERS: readonly unknown[] = ['confirm', 'reopen', 'withdraw'];

export const POST = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  requireOrigin(request);
  const input = await readJson(request, 4096);
  const key = await shopperIssueKey(request, input.store, orderNumberParam);
  if (!ANSWERS.includes(input.answer)) throw new ApiError(400, MESSAGES.chooseAnswer);
  return NextResponse.json(await shopperAnswer(key, input.answer as ShopperAnswer, new Date()));
});
