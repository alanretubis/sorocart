import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { readRates } from '@/lib/stellar/reflector';

export const dynamic = 'force-dynamic';

const handle = apiRoute(async (_request: Request) => NextResponse.json({ rates: await readRates() }));

// Public and the same for everyone, so unlike other routes a shared cache may keep an answer that has rates.
export async function GET(request: Request): Promise<Response> {
  const response = await handle(request);
  if (response.ok && (await response.clone().json()).rates) {
    response.headers.set('Cache-Control', 'public, max-age=60, s-maxage=300');
    response.headers.delete('Vary');
  }
  return response;
}
