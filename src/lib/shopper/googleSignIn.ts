import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { randomToken, tokenHash } from '@/lib/auth/session';
import { googleConfig } from './googleConfig';
import { pkceChallenge, validateGoogleClaims } from './idToken';
import { safeReturnPath } from './returnPath';
import { createShopperSession } from './shopperSession';

export const OAUTH_STATE_SECONDS = 10 * 60;
const TOKEN_TIMEOUT_MS = 10_000;
const FAILED = 'Google sign-in failed';

// A failed sign-in. `publicKey` is set once the state row identified the store, so
// the shopper can be sent back to it. No other detail is carried or logged.
export class SignInFailure extends ApiError {
  constructor(public readonly publicKey?: string) { super(400, FAILED); }
}

export async function startGoogleSignIn(publicKey: unknown, returnPath: unknown): Promise<{ authorizeUrl: string; browserToken: string }> {
  const config = googleConfig();
  if (typeof publicKey !== 'string' || publicKey.length > 128) throw new ApiError(404, 'Store not found');
  const store = await prisma.store.findFirst({ where: { user: { publicKey }, publishedAt: { not: null } }, select: { id: true } });
  if (!store) throw new ApiError(404, 'Store not found');

  const now = new Date();
  // Bounded cleanup, like wallet challenges; expiry checks stay authoritative.
  const old = await prisma.oAuthState.findMany({ where: { expiresAt: { lte: now } }, select: { id: true }, take: 100 });
  if (old.length) await prisma.oAuthState.deleteMany({ where: { id: { in: old.map((r) => r.id) }, expiresAt: { lte: now } } });

  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();
  const browserToken = randomToken();
  await prisma.oAuthState.create({
    data: {
      storeId: store.id, stateHash: tokenHash(state), nonce, codeVerifier,
      returnPath: safeReturnPath(returnPath, publicKey), browserHash: tokenHash(browserToken),
      expiresAt: new Date(now.getTime() + OAUTH_STATE_SECONDS * 1000),
    },
  });
  const url = new URL(config.authUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: pkceChallenge(codeVerifier), code_challenge_method: 'S256',
  }).toString();
  return { authorizeUrl: url.toString(), browserToken };
}

interface CallbackParams { code: string | null; state: string | null; error: string | null }

export async function completeGoogleSignIn(params: CallbackParams, browserToken: string | null) {
  const config = googleConfig();
  if (!params.state || params.state.length > 128) throw new SignInFailure();
  const row = await prisma.oAuthState.findUnique({ where: { stateHash: tokenHash(params.state) } });
  if (!row) throw new SignInFailure();
  const store = await prisma.store.findUnique({ where: { id: row.storeId }, select: { user: { select: { publicKey: true } } } });
  const publicKey = store?.user.publicKey;

  if (!browserToken || row.expiresAt <= new Date()) throw new SignInFailure(publicKey);
  // Consume before any network call, so a replay finds nothing. Only the browser that
  // started the sign-in can consume it.
  const consumed = await prisma.oAuthState.deleteMany({
    where: { id: row.id, browserHash: tokenHash(browserToken), expiresAt: { gt: new Date() } },
  });
  if (consumed.count !== 1) throw new SignInFailure(publicKey);
  if (params.error || !params.code || params.code.length > 2048) throw new SignInFailure(publicKey);

  try {
    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code, client_id: config.clientId, client_secret: config.clientSecret,
        redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: row.codeVerifier,
      }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
    if (!response.ok) throw new SignInFailure(publicKey);
    const body = await response.json() as { id_token?: unknown };
    if (typeof body.id_token !== 'string') throw new SignInFailure(publicKey);
    const parts = body.id_token.split('.');
    if (parts.length !== 3) throw new SignInFailure(publicKey);
    const identity = validateGoogleClaims(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')), {
      audience: config.clientId, issuers: config.issuers, nonce: row.nonce,
    });

    let account = await prisma.shopperAccount.findUnique({ where: { storeId_googleSub: { storeId: row.storeId, googleSub: identity.sub } } });
    if (!account) {
      const byEmail = await prisma.shopperAccount.findUnique({ where: { storeId_email: { storeId: row.storeId, email: identity.email } } });
      // Only an account with no Google id yet (made another way) is linked by email. One already
      // tied to a different Google user is never reassigned, even to the same address.
      if (byEmail?.googleSub) throw new SignInFailure(publicKey);
      account = byEmail
        ? await prisma.shopperAccount.update({ where: { id: byEmail.id }, data: { googleSub: identity.sub, name: byEmail.name ?? identity.name } })
        : await prisma.shopperAccount.create({ data: { storeId: row.storeId, googleSub: identity.sub, email: identity.email, name: identity.name } });
    }
    const session = await createShopperSession(account.id);
    return { sessionToken: session.token, expiresAt: session.expiresAt, returnPath: row.returnPath, publicKey: publicKey ?? '' };
  } catch (error) {
    // Network errors, timeouts, bad JSON and bad claims all look the same to the shopper.
    throw error instanceof SignInFailure ? error : new SignInFailure(publicKey);
  }
}
