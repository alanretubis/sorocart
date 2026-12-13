import { NextResponse } from 'next/server';
import { apiRoute, readJson, readOptionalJson } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { readStoreGoogleSettings, saveStoreGoogleSettings } from '@/lib/shopper/storeGoogleSettings';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await readStoreGoogleSettings(storeId));
});

export const PUT = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const { storeId: rawStoreId, clientId, clientSecret } = await readJson(request, 2048);
  const { storeId } = await resolveOwnedStore(wallet, rawStoreId);
  return NextResponse.json(await saveStoreGoogleSettings(storeId, { clientId, clientSecret }));
});

export const DELETE = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const { storeId } = await resolveOwnedStore(wallet, (await readOptionalJson(request)).storeId);
  return NextResponse.json(await saveStoreGoogleSettings(storeId, null));
});
