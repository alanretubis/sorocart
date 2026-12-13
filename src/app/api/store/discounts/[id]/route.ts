import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { setDiscountActive } from '@/lib/discounts/store';

export const dynamic = 'force-dynamic';

// Only `active` is read from the body; a code or a use count sent with it has no effect.
export const PATCH = apiRoute(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const wallet = await requireOwnerSession(request);
  const body = await readJson(request, 1024);
  const { storeId } = await resolveOwnedStore(wallet, bodyStoreId(request, body));
  if (typeof body.active !== 'boolean') throw new ApiError(400, 'Choose active or inactive.');
  return NextResponse.json({ discount: await setDiscountActive(storeId, id, body.active) });
});
