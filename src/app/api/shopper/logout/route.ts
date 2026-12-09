import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { deleteShopperSession } from '@/lib/shopper/shopperSession';

export const dynamic = 'force-dynamic';
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await deleteShopperSession(request);
  const response = NextResponse.json({ success: true });
  setAuthCookie(response, 'shopper', '', 0, 'lax');
  return response;
});
