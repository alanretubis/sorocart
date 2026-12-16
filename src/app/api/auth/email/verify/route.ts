import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { verifyOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { createOwnerSession } from '@/lib/auth/ownerSession';
import { readCookie, requireOrigin, SESSION_SECONDS, setAuthCookie } from '@/lib/auth/session';
import { ADMIN_BROWSER_SECONDS, confirmAdminBrowser } from '@/lib/platformAdmin/adminBrowser';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'signIn');
  const body = await readJson(request, 2048);
  const { userId } = await verifyOwnerEmailCode(body.code, readCookie(request, 'owner-email-code'));
  const adminBrowser = await confirmAdminBrowser(userId, readCookie(request, 'admin-browser'));
  const session = await createOwnerSession(userId, 'EMAIL');
  const response = NextResponse.json({ ok: true });
  setAuthCookie(response, 'owner-email-code', '', 0);
  setAuthCookie(response, 'session', session.token, SESSION_SECONDS);
  if (adminBrowser) setAuthCookie(response, 'admin-browser', adminBrowser, ADMIN_BROWSER_SECONDS);
  return response;
});
