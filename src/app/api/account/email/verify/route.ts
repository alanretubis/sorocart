import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { verifyOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { readCookie, requireOwner, setAuthCookie } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

// Adds the email the code was sent to to the signed-in account. The session is kept as it is: linking never
// creates or replaces one. 409 when another account has the email or this account already has another one.
export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 2048);
  await verifyOwnerEmailCode(body.code, readCookie(request, 'owner-email-code'), owner.userId);
  const response = NextResponse.json({ ok: true });
  setAuthCookie(response, 'owner-email-code', '', 0);
  return response;
});
