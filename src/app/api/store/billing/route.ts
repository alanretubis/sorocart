import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveOwnedStore } from '@/lib/auth/session';
import { enrollMerchant, readMerchantBilling } from '@/lib/platformAdmin/merchant';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json(await readMerchantBilling(storeId));
});

// The store comes only from the verified storeId; only the plan's terms are passed on, so a legacy
// `ownerWallet` in the body has no effect.
export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const input = await readJson(request, 1024);
  const { storeId } = await resolveOwnedStore(owner, bodyStoreId(request, input));
  const { id, name, priceCents, cadence } = input;
  // Enrolling signs nothing on Stellar, so no wallet is needed; the audit actor is the account's wallet as
  // before, else its email, else its id.
  const actor = owner.wallet ?? owner.email ?? `account:${owner.userId}`;
  return NextResponse.json(await enrollMerchant({ storeId, actor }, { id, name, priceCents, cadence }), { status: 201 });
});
