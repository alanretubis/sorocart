import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute } from '@/lib/auth/http';
import { readCookie, requireOrigin, setAuthCookie, tokenHash } from '@/lib/auth/session';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const token = readCookie(request, 'session');
  if (token) await prisma.ownerSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
  // A Google link started in this browser would otherwise stay completable for its 10 minutes after sign-out,
  // letting the next person on a shared device attach their Google account to this account.
  const oauth = readCookie(request, 'oauth');
  if (oauth) await prisma.oAuthState.deleteMany({ where: { kind: 'OWNER_LINK', browserHash: tokenHash(oauth) } });
  const response = NextResponse.json({ success: true });
  setAuthCookie(response, 'session', '', 0);
  setAuthCookie(response, 'challenge', '', 0);
  setAuthCookie(response, 'oauth', '', 0, 'lax');
  return response;
});
