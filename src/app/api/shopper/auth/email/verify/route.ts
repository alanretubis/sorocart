import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { readCookie, requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { verifyShopperEmailCode } from '@/lib/shopper/emailSignIn';
import { SHOPPER_SESSION_SECONDS } from '@/lib/shopper/shopperSession';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 2048);
  const token = await verifyShopperEmailCode(body.store, body.code, readCookie(request, 'email-code'));
  const response = NextResponse.json({ ok: true });
  setAuthCookie(response, 'email-code', '', 0);
  setAuthCookie(response, 'shopper', token, SHOPPER_SESSION_SECONDS, 'lax');
  return response;
});
