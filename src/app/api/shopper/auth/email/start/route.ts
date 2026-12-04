import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { EMAIL_CODE_SECONDS, requestShopperEmailCode } from '@/lib/shopper/emailSignIn';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 2048);
  const browserToken = await requestShopperEmailCode(body.store, body.email);
  const response = NextResponse.json({ ok: true });
  setAuthCookie(response, 'email-code', browserToken, EMAIL_CODE_SECONDS);
  return response;
});
