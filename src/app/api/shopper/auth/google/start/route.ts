import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { OAUTH_STATE_SECONDS, startGoogleSignIn } from '@/lib/shopper/googleSignIn';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 2048);
  const { authorizeUrl, browserToken } = await startGoogleSignIn(body.store, body.returnPath);
  const response = NextResponse.json({ authorizeUrl });
  setAuthCookie(response, 'oauth', browserToken, OAUTH_STATE_SECONDS, 'lax');
  return response;
});
