import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveStoreOrFirst } from '@/lib/auth/session';
import { getPaymentSettings, parsePaymentAddress, setHoldPayments, setPaymentAddress } from '@/lib/paymentSettings';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId, owner } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await getPaymentSettings(storeId, owner.wallet));
});

export const PATCH = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 1024);
  if ('holdPayments' in body) {
    const { storeId } = await resolveStoreOrFirst(owner, bodyStoreId(request, body));
    return NextResponse.json(await setHoldPayments(storeId, body.holdPayments));
  }
  // The address is checked first so an invalid one never creates the owner's first store.
  parsePaymentAddress(body.address);
  const { storeId } = await resolveStoreOrFirst(owner, bodyStoreId(request, body));
  return NextResponse.json(await setPaymentAddress(storeId, owner.wallet, body.address));
});
