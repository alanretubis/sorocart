import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { billingRequiredAt, nowForRequest } from '@/lib/billing/status';

export const dynamic = 'force-dynamic';

// Whether the pricing page exists now: only in the 'Plans with limits' billing mode. Pages built ahead of time ask
// here before linking to it.
export const GET = apiRoute(async (request: Request) =>
  NextResponse.json({ visible: await billingRequiredAt(nowForRequest(request)) }));
