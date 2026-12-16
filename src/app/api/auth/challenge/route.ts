import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { CHALLENGE_SECONDS, randomToken, requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { issueChallenge } from '@/lib/auth/walletChallenge';
import { enforceLimit } from '@/lib/rateLimit';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 8192);
  const browserToken = randomToken();
  const challenge = await issueChallenge(body.publicKey, browserToken);
  const response = NextResponse.json({ id: challenge.id, message: challenge.message, expiresAt: challenge.expiresAt.toISOString() });
  setAuthCookie(response, 'challenge', browserToken, CHALLENGE_SECONDS);
  return response;
});
