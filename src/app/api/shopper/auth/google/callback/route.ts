import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { setLogError } from '@/lib/log';
import { appOrigin, readCookie, setAuthCookie } from '@/lib/auth/session';
import { completeGoogleSignIn, SignInFailure } from '@/lib/shopper/googleSignIn';
import { SHOPPER_SESSION_SECONDS } from '@/lib/shopper/shopperSession';
import { storefrontPath } from '@/lib/stores/queries';

export const dynamic = 'force-dynamic';

// Google sends the shopper back here. Every outcome is a redirect to a page: the
// store on success or failure, or the home page when the store is unknown. No
// detail about why a sign-in failed reaches the address bar.
export const GET = apiRoute(async (request: Request) => {
  const origin = appOrigin();
  const query = new URL(request.url).searchParams;
  let response: NextResponse;
  try {
    const result = await completeGoogleSignIn(
      { code: query.get('code'), state: query.get('state'), error: query.get('error') },
      readCookie(request, 'oauth'),
    );
    response = NextResponse.redirect(new URL(result.returnPath, origin));
    setAuthCookie(response, 'shopper', result.sessionToken, SHOPPER_SESSION_SECONDS, 'lax');
  } catch (error) {
    if (!(error instanceof SignInFailure) && !(error instanceof ApiError)) setLogError(error);
    const handle = error instanceof SignInFailure ? error.handle : undefined;
    response = NextResponse.redirect(new URL(handle ? `${storefrontPath(handle)}?signin=failed` : '/', origin));
  }
  setAuthCookie(response, 'oauth', '', 0, 'lax');
  return response;
});
