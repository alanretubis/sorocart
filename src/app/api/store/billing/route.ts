import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { enrollMerchant, readMerchantBilling } from '@/lib/platformAdmin/merchant';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await readMerchantBilling(storeId));
});

// The store comes only from the verified storeId; only the plan's terms are passed on, so a legacy
// `ownerWallet` in the body has no effect.
export const POST = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const input = await readJson(request, 1024);
  const owner = await resolveOwnedStore(wallet, bodyStoreId(request, input));
  const { id, name, priceCents, cadence } = input;
  return NextResponse.json(await enrollMerchant(owner, { id, name, priceCents, cadence }), { status: 201 });
});
