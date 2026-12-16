import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { CheckoutConflict, parseContact, placeOrder } from '@/lib/shopper/checkout';
import { DiscountConflict, INVALID_CODE } from '@/lib/discounts/redeem';
import { normalizeCode } from '@/lib/discounts/rules';
import { nowForRequest } from '@/lib/billing/status';
import { parseLocation } from '@/lib/shopper/location';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { orderableStoreId } from '@/lib/shopper/store';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

// Absent, null or '' is no code; anything else must be a string of at most 32 characters that normalizes to a code.
function readDiscountCode(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const code = typeof value === 'string' && value.length <= 32 ? normalizeCode(value) : null;
  if (!code) throw new DiscountConflict(INVALID_CODE);
  return code;
}

// The body supplies the store, four contact fields, an optional delivery pin and an optional discount code; nothing else
// in it is read, so a price, subtotal, discount or status sent by the browser has no effect.
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'checkout');
  const body = await readJson(request, 4096);
  // No new order while the store is unavailable (403).
  const storeId = await orderableStoreId(body.store, request);
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to check out.');
  const contact = parseContact(body);
  const location = parseLocation(body.location);
  try {
    const discountCode = readDiscountCode(body.discountCode);
    const { number } = await placeOrder(session.accountId, storeId, contact, location, discountCode, nowForRequest(request));
    return NextResponse.json({ number }, { status: 201 });
  } catch (error) {
    if (error instanceof DiscountConflict) return NextResponse.json({ error: error.message, discount: error.refusal.code }, { status: 409 });
    if (error instanceof CheckoutConflict) return NextResponse.json({ error: error.message, issues: error.issues }, { status: 409 });
    throw error;
  }
});
