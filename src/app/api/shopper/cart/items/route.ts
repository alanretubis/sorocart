import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin } from '@/lib/auth/session';
import { addToCart, CART_COOKIE_SECONDS, loadCartOwner, setQuantity, storeCartCookie, writeCartCookies } from '@/lib/shopper/cart';
import { orderableStoreId, publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Only the store, product and quantity are read from the body. Any price or total sent is ignored.
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 4096);
  // Adding is refused while the store is unavailable; reading and changing the cart still work.
  const storeId = await orderableStoreId(body.store, request);
  const { owner, cookies } = await loadCartOwner(request, storeId);
  const { cartView, newGuestToken } = await addToCart(owner, storeId, body.productId as string, body.quantity as number);
  const response = NextResponse.json({ cart: cartView });
  // A new guest cart replaces whatever this store's cookie held; the other changes (an old cookie cleared) still apply.
  const kind = storeCartCookie(storeId);
  writeCartCookies(response, newGuestToken
    ? [...cookies.filter((c) => c.kind !== kind), { kind, value: newGuestToken, maxAge: CART_COOKIE_SECONDS }]
    : cookies);
  return response;
});

export const PATCH = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 4096);
  const storeId = await publishedStoreId(body.store);
  const { owner, cookies } = await loadCartOwner(request, storeId);
  const response = NextResponse.json({ cart: await setQuantity(owner, storeId, body.productId as string, body.quantity as number) });
  writeCartCookies(response, cookies);
  return response;
});
