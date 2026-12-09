import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { readStoreGoogleSettings, saveStoreGoogleSettings } from '@/lib/shopper/storeGoogleSettings';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const owner = await requireStoreOwner(request);
  return NextResponse.json(await readStoreGoogleSettings(owner));
});

export const PUT = apiRoute(async (request: Request) => {
  const owner = await requireStoreOwner(request);
  const { clientId, clientSecret } = await readJson(request, 2048);
  return NextResponse.json(await saveStoreGoogleSettings(owner, { clientId, clientSecret }));
});

export const DELETE = apiRoute(async (request: Request) => {
  const owner = await requireStoreOwner(request);
  return NextResponse.json(await saveStoreGoogleSettings(owner, null));
});
