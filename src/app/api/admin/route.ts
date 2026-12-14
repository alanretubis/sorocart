import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requirePlatformAdmin } from '@/lib/platformAdmin/access';
import { readDashboard } from '@/lib/platformAdmin/dashboard';
import { changeBilling } from '@/lib/platformAdmin/billing';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  await requirePlatformAdmin(request);
  return NextResponse.json(await readDashboard(new URL(request.url).searchParams));
});

export const POST = apiRoute(async (request: Request) => {
  const { email: actor } = await requirePlatformAdmin(request);
  return NextResponse.json(await changeBilling(actor, await readJson(request, 4096)));
});
