import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { linkWallet } from '@/lib/auth/linkWallet';
import { readCookie, requireOwner, setAuthCookie } from '@/lib/auth/session';
import { verifyLinkChallenge } from '@/lib/auth/walletChallenge';

// Links the wallet that signed the link challenge to the signed-in account. The current session is kept,
// method unchanged.
export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 8192);
  const publicKey = await verifyLinkChallenge(body.id, body.signature, readCookie(request, 'challenge'));
  await linkWallet(owner.userId, publicKey);
  const response = NextResponse.json({ wallet: publicKey });
  setAuthCookie(response, 'challenge', '', 0);
  return response;
});
