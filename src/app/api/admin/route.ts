import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requirePlatformAdmin } from '@/lib/platformAdmin/access';
import { requireRecentCode } from '@/lib/platformAdmin/recentCode';
import { readDashboard } from '@/lib/platformAdmin/dashboard';
import { refreshHeldPayment } from '@/lib/escrow/held';
import { later } from '@/lib/later';
import { changeBilling } from '@/lib/platformAdmin/billing';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  await requirePlatformAdmin(request);
  return NextResponse.json(await readDashboard(new URL(request.url).searchParams));
});

export const POST = apiRoute(async (request: Request) => {
  const admin = await requirePlatformAdmin(request);
  const input = await readJson(request, 4096);
  requireRecentCode(admin, input.action);
  const changed = await changeBilling(admin.email, input);
  if (input.action === 'decideHeldPayment' && changed?.id) later(() => refreshHeldPayment(changed.id));
  return NextResponse.json(changed);
});
