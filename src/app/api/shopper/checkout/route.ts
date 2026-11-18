import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { CheckoutConflict, parseContact, placeOrder } from '@/lib/shopper/checkout';
import { parseLocation } from '@/lib/shopper/location';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// The body supplies the store, four contact fields and an optional delivery pin; nothing else in it is read, so a price or status
// sent by the browser has no effect.
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 4096);
  const storeId = await publishedStoreId(body.store);
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to check out.');
  const contact = parseContact(body);
  const location = parseLocation(body.location);
  try {
    const { number } = await placeOrder(session.accountId, storeId, contact, location);
    return NextResponse.json({ number }, { status: 201 });
  } catch (error) {
    if (error instanceof CheckoutConflict) return NextResponse.json({ error: error.message, issues: error.issues }, { status: 409 });
    throw error;
  }
});
