import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { getSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const GET = apiRoute(async (request: Request) => {
  const session = await getSession(request);
  return NextResponse.json({ publicKey: session?.publicKey ?? null, expiresAt: session?.expiresAt.toISOString() ?? null });
});
