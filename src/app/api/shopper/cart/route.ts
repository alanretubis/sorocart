import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { getCartView, loadCartOwner, writeCartCookies } from '@/lib/shopper/cart';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Reading also merges a guest cart into a signed-in shopper's cart and clears the guest cookie.
export const GET = apiRoute(async (request: Request) => {
  const storeId = await publishedStoreId(new URL(request.url).searchParams.get('store'));
  const { owner, cookies } = await loadCartOwner(request, storeId);
  const response = NextResponse.json({ cart: await getCartView(owner, storeId) });
  writeCartCookies(response, cookies);
  return response;
});
