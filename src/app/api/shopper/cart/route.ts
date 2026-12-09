import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { setAuthCookie } from '@/lib/auth/session';
import { getCartView, loadCartOwner } from '@/lib/shopper/cart';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Reading also merges a guest cart into a signed-in shopper's cart and clears the guest cookie.
export const GET = apiRoute(async (request: Request) => {
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const { owner, clearGuestCookie } = await loadCartOwner(request, storeId);
  const response = NextResponse.json({ cart: await getCartView(owner, storeId) });
  if (clearGuestCookie) setAuthCookie(response, 'cart', '', 0, 'lax');
  return response;
});
