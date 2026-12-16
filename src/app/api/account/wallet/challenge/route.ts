import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { CHALLENGE_SECONDS, randomToken, requireOwner, setAuthCookie } from '@/lib/auth/session';
import { issueChallenge } from '@/lib/auth/walletChallenge';
import { enforceLimit } from '@/lib/rateLimit';

// A challenge for linking a wallet to the signed-in account. Its message says so, so a sign-in signature
// never links and a link signature never signs in.
export const POST = apiRoute(async (request: Request) => {
  await requireOwner(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 8192);
  const browserToken = randomToken();
  const challenge = await issueChallenge(body.publicKey, browserToken, 'link');
  const response = NextResponse.json({ id: challenge.id, message: challenge.message, expiresAt: challenge.expiresAt.toISOString() });
  setAuthCookie(response, 'challenge', browserToken, CHALLENGE_SECONDS);
  return response;
});
