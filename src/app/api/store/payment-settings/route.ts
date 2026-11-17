import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { getPaymentSettings, setPaymentAddress } from '@/lib/paymentSettings';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json(await getPaymentSettings(publicKey));
});

export const PATCH = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  const body = await readJson(request, 1024);
  return NextResponse.json(await setPaymentAddress(publicKey, body.address));
});
