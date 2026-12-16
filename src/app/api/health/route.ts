import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { logError } from '@/lib/log';

export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 3_000;

// For uptime monitors: 200 while the app can reach its database, else 503. Public, so it says nothing more.
export async function GET(): Promise<NextResponse> {
  let timer: NodeJS.Timeout | undefined;
  let up = true;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('database check timed out')), TIMEOUT_MS); }),
    ]);
  } catch (error) {
    up = false;
    logError('health check failed', error);
  } finally { clearTimeout(timer); }
  return NextResponse.json({ status: up ? 'ok' : 'unavailable', database: up ? 'ok' : 'unavailable' }, { status: up ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
