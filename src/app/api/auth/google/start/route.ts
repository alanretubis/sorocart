import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { setLogError } from '@/lib/log';
import { startOwnerGoogle } from '@/lib/auth/ownerGoogle';
import { appOrigin, getOwner, setAuthCookie } from '@/lib/auth/session';
import { OAUTH_STATE_SECONDS } from '@/lib/shopper/googleOAuth';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

// An owner's browser navigates here to sign in with Google (?purpose=sign-in, or ?purpose=admin from /admin) or to add Google to the
// signed-in account (?purpose=link&account=<id>). A navigation cannot send the account header owner requests use, so the
// link names the account its page works as; it is only compared with the session's, and a missing or different one
// links nothing (another tab may have signed in to another account). Success is a redirect to Google; any other failure a redirect to
// /?signin=failed, or /admin?signin=failed from /admin.
export const GET = apiRoute(async (request: Request) => {
  const origin = appOrigin();
  const params = new URL(request.url).searchParams;
  const purpose = params.get('purpose');
  try {
    if (purpose !== 'sign-in' && purpose !== 'link' && purpose !== 'admin') throw new Error('unknown purpose');
    await enforceLimit(request, 'signIn');
    let userId: string | undefined;
    if (purpose === 'link') {
      // Only an owner session can link; a shopper session is a different cookie and never counts.
      const owner = await getOwner(request);
      if (!owner) throw new Error('not signed in');
      if (params.get('account') !== owner.userId) return NextResponse.redirect(new URL('/?account=changed', origin), 302);
      userId = owner.userId;
    }
    const { authorizeUrl, browserToken } = await startOwnerGoogle(purpose, userId);
    const response = NextResponse.redirect(authorizeUrl, 302);
    setAuthCookie(response, 'oauth', browserToken, OAUTH_STATE_SECONDS, 'lax');
    return response;
  } catch (error) {
    if (!(error instanceof ApiError)) setLogError(error);
    return NextResponse.redirect(new URL(purpose === 'admin' ? '/admin?signin=failed' : '/?signin=failed', origin), 302);
  }
});
