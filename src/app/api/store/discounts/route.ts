import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwnerSession, resolveStoreIfAny } from '@/lib/auth/session';
import { parseDiscountInput } from '@/lib/discounts/rules';
import { createDiscount, listDiscounts } from '@/lib/discounts/store';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  // A wallet with no store yet has no codes.
  return NextResponse.json({ discounts: storeId === null ? [] : await listDiscounts(storeId) });
});

export const POST = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const body = await readJson(request, 4096);
  const storeId = await resolveStoreIfAny(wallet, bodyStoreId(request, body));
  // A wallet with no store yet gets the same answer as before stores were explicit.
  if (storeId === null) throw new ApiError(404, 'Save your store first, then add codes.');
  const terms = parseDiscountInput(body);
  return NextResponse.json({ discount: await createDiscount(storeId, terms) }, { status: 201 });
});
