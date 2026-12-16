import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { readCookie, requireOrigin, SESSION_SECONDS, setAuthCookie } from '@/lib/auth/session';
import { verifyChallenge } from '@/lib/auth/walletChallenge';
import { enforceLimit } from '@/lib/rateLimit';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 8192);
  const session = await verifyChallenge(body.id, body.signature, readCookie(request, 'challenge'), readCookie(request, 'session'));
  const response = NextResponse.json({ publicKey: session.publicKey, expiresAt: session.expiresAt.toISOString() });
  setAuthCookie(response, 'session', session.token, SESSION_SECONDS);
  setAuthCookie(response, 'challenge', '', 0);
  return response;
});
