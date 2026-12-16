import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { OWNER_EMAIL_CODE_SECONDS, requestOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { requireOwner, setAuthCookie } from '@/lib/auth/session';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

// Emails a code for adding this email to the signed-in account (account settings). Same limits and cookie as
// the sign-in code; the code is bound to the account, so it can only link, never sign in.
export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  await enforceLimit(request, 'emailCode');
  const body = await readJson(request, 2048);
  const browserToken = await requestOwnerEmailCode(body.email, owner.userId);
  const response = NextResponse.json({ ok: true });
  setAuthCookie(response, 'owner-email-code', browserToken, OWNER_EMAIL_CODE_SECONDS);
  return response;
});
