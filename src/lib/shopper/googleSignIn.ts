import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { randomToken, tokenHash } from '@/lib/auth/session';
import { googleConfig } from './googleConfig';
import { clientBinding, exchangeGoogleCode, googleAuthorizeUrl, googleOwnsAddress, OAUTH_STATE_SECONDS, purgeExpiredOAuthStates } from './googleOAuth';
import { storeGoogleCredentials, storeGoogleSelect } from './storeGoogleSettings';
import { safeReturnPath } from './returnPath';
import { createShopperSession } from './shopperSession';
import { publishedStoreRef } from './store';

export { OAUTH_STATE_SECONDS } from './googleOAuth';
const FAILED = 'Google sign-in failed';

// A failed sign-in. `handle` is set once the state row identified the store, so
// the shopper can be sent back to it. No other detail is carried or logged.
export class SignInFailure extends ApiError {
  constructor(public readonly handle?: string) { super(400, FAILED); }
}

// `storeKey` is the store's handle (or, from older clients, the owner's wallet: the first store).
export async function startGoogleSignIn(storeKey: unknown, returnPath: unknown): Promise<{ authorizeUrl: string; browserToken: string }> {
  const ref = await publishedStoreRef(storeKey);
  const store = await prisma.store.findUnique({ where: { id: ref.id }, select: { id: true, googleSignIn: { select: storeGoogleSelect } } });
  if (!store) throw new ApiError(404, 'Store not found');
  const credentials = storeGoogleCredentials(store.id, store.googleSignIn);
  const config = googleConfig(credentials ?? null, 'shopper');

  const now = new Date();
  await purgeExpiredOAuthStates(now);

  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();
  const browserToken = randomToken();
  await prisma.oAuthState.create({
    data: {
      kind: 'SHOPPER', storeId: store.id, stateHash: tokenHash(state), nonce, codeVerifier, googleClientBinding: clientBinding(config, browserToken),
      returnPath: safeReturnPath(returnPath, ref.handle), browserHash: tokenHash(browserToken),
      expiresAt: new Date(now.getTime() + OAUTH_STATE_SECONDS * 1000),
    },
  });
  return { authorizeUrl: googleAuthorizeUrl(config, { state, nonce, codeVerifier }), browserToken };
}

interface CallbackParams { code: string | null; state: string | null; error: string | null }

export async function completeGoogleSignIn(params: CallbackParams, browserToken: string | null) {
  if (!params.state || params.state.length > 128) throw new SignInFailure();
  const row = await prisma.oAuthState.findUnique({ where: { stateHash: tokenHash(params.state) } });
  // Only a shopper sign-in started for a store completes here; an owner sign-in or link state never does.
  if (!row || row.kind !== 'SHOPPER' || !row.storeId) throw new SignInFailure();
  const storeId = row.storeId;
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { publishedAt: true, handle: true, googleSignIn: { select: storeGoogleSelect } } });
  const handle = store?.handle ?? undefined;

  if (!browserToken || row.expiresAt <= new Date()) throw new SignInFailure(handle);
  // Consume before any network call, so a replay finds nothing. Only the browser that
  // started the sign-in can consume it.
  const consumed = await prisma.oAuthState.deleteMany({
    where: { id: row.id, browserHash: tokenHash(browserToken), expiresAt: { gt: new Date() } },
  });
  if (consumed.count !== 1) throw new SignInFailure(handle);
  if (params.error || !params.code || params.code.length > 2048) throw new SignInFailure(handle);

  try {
    if (!store?.publishedAt) throw new SignInFailure(handle);
    const config = googleConfig(storeGoogleCredentials(storeId, store.googleSignIn) ?? null, 'shopper');
    if ((row.googleClientBinding && row.googleClientBinding !== clientBinding(config, browserToken)) ||
        (!row.googleClientBinding && store.googleSignIn)) throw new SignInFailure(handle);
    // Token endpoint errors, bad JSON and bad claims throw here and become a SignInFailure below.
    const { identity, hostedDomain } = await exchangeGoogleCode(config, params.code, row.codeVerifier, row.nonce);

    let account = await prisma.shopperAccount.findUnique({ where: { storeId_googleSub: { storeId, googleSub: identity.sub } } });
    if (!account) {
      const email = identity.email.toLowerCase();
      const byEmail = await prisma.shopperAccount.findUnique({ where: { storeId_email: { storeId, email } } });
      // Google can vouch for current mailbox ownership for Gmail and Workspace addresses.
      // An account linked to another Google subject cannot be reassigned by email.
      if (byEmail && (byEmail.googleSub || !googleOwnsAddress(email, hostedDomain))) throw new SignInFailure(handle);
      account = byEmail
        ? await prisma.shopperAccount.update({ where: { id: byEmail.id, googleSub: null }, data: { googleSub: identity.sub, name: byEmail.name ?? identity.name } })
        : await prisma.shopperAccount.create({ data: { storeId, googleSub: identity.sub, email, name: identity.name } });
    }
    const session = await createShopperSession(account.id);
    return { sessionToken: session.token, expiresAt: session.expiresAt, returnPath: row.returnPath, handle: handle ?? '' };
  } catch (error) {
    // Network errors, timeouts, bad JSON and bad claims all look the same to the shopper.
    throw error instanceof SignInFailure ? error : new SignInFailure(handle);
  }
}
