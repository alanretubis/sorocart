import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { addToCart, CART_COOKIE_SECONDS, loadCartOwner, setQuantity } from '@/lib/shopper/cart';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Only the store, product and quantity are read from the body. Any price or total sent is ignored.
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 4096);
  const storeId = await publishedStoreId(body.store);
  const { owner, clearGuestCookie } = await loadCartOwner(request, storeId);
  const { cartView, newGuestToken } = await addToCart(owner, storeId, body.productId as string, body.quantity as number);
  const response = NextResponse.json({ cart: cartView });
  if (newGuestToken) setAuthCookie(response, 'cart', newGuestToken, CART_COOKIE_SECONDS, 'lax');
  else if (clearGuestCookie) setAuthCookie(response, 'cart', '', 0, 'lax');
  return response;
});

export const PATCH = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 4096);
  const storeId = await publishedStoreId(body.store);
  const { owner, clearGuestCookie } = await loadCartOwner(request, storeId);
  const response = NextResponse.json({ cart: await setQuantity(owner, storeId, body.productId as string, body.quantity as number) });
  if (clearGuestCookie) setAuthCookie(response, 'cart', '', 0, 'lax');
  return response;
});
