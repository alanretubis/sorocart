import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { startOwnerGoogle } from '@/lib/auth/ownerGoogle';
import { appOrigin, getOwner, setAuthCookie } from '@/lib/auth/session';
import { OAUTH_STATE_SECONDS } from '@/lib/shopper/googleOAuth';

export const dynamic = 'force-dynamic';

// An owner's browser navigates here to sign in with Google (?purpose=sign-in) or to add Google to the
// signed-in account (?purpose=link). Success is a redirect to Google; any failure a redirect to /?signin=failed.
export const GET = apiRoute(async (request: Request) => {
  const origin = appOrigin();
  const purpose = new URL(request.url).searchParams.get('purpose');
  try {
    if (purpose !== 'sign-in' && purpose !== 'link') throw new Error('unknown purpose');
    let userId: string | undefined;
    if (purpose === 'link') {
      // Only an owner session can link; a shopper session is a different cookie and never counts.
      const owner = await getOwner(request);
      if (!owner) throw new Error('not signed in');
      userId = owner.userId;
    }
    const { authorizeUrl, browserToken } = await startOwnerGoogle(purpose, userId);
    const response = NextResponse.redirect(authorizeUrl, 302);
    setAuthCookie(response, 'oauth', browserToken, OAUTH_STATE_SECONDS, 'lax');
    return response;
  } catch {
    return NextResponse.redirect(new URL('/?signin=failed', origin), 302);
  }
});
