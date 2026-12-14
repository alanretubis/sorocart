import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwnerSession, resolveStoreOrFirst } from '@/lib/auth/session';
import { getPaymentSettings, parsePaymentAddress, setPaymentAddress } from '@/lib/paymentSettings';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId, wallet } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await getPaymentSettings(storeId, wallet));
});

export const PATCH = apiRoute(async (request: Request) => {
  const owner = await requireOwnerSession(request);
  const body = await readJson(request, 1024);
  // The address is checked first so an invalid one never creates the owner's first store.
  parsePaymentAddress(body.address);
  const { storeId, wallet } = await resolveStoreOrFirst(owner, bodyStoreId(request, body));
  return NextResponse.json(await setPaymentAddress(storeId, wallet, body.address));
});
