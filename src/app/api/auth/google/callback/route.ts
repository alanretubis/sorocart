import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { setLogError } from '@/lib/log';
import { completeOwnerGoogle, OwnerGoogleFailure } from '@/lib/auth/ownerGoogle';
import { appOrigin, readCookie, SESSION_SECONDS, setAuthCookie } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

// Google sends the owner back here. A sign-in sets the owner session (lax: this is a top-level navigation from
// Google, which a strict cookie would not survive) and goes to /; a link sets no session and goes to
// /?account=linked. Every failure is a redirect to the failure's page, /?signin=failed unless it has its own.
export const GET = apiRoute(async (request: Request) => {
  const origin = appOrigin();
  const query = new URL(request.url).searchParams;
  let response: NextResponse;
  try {
    const result = await completeOwnerGoogle(
      { code: query.get('code'), state: query.get('state'), error: query.get('error') },
      readCookie(request, 'oauth'),
    );
    response = NextResponse.redirect(new URL(result.returnPath, origin));
    if (result.sessionToken) setAuthCookie(response, 'session', result.sessionToken, SESSION_SECONDS, 'lax');
  } catch (error) {
    if (!(error instanceof OwnerGoogleFailure) && !(error instanceof ApiError)) setLogError(error);
    response = NextResponse.redirect(new URL(error instanceof OwnerGoogleFailure ? error.returnPath : '/?signin=failed', origin));
  }
  setAuthCookie(response, 'oauth', '', 0, 'lax');
  return response;
});
