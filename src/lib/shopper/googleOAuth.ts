import { createHmac } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import type { GoogleConfig } from './googleConfig';
import { pkceChallenge, validateGoogleClaims, type GoogleIdentity } from './idToken';

// The Google OAuth steps shared by the shopper and owner flows. Each flow keeps its own state rules and
// failure type: errors thrown here are a plain 400 that the caller replaces with its own failure.

export const OAUTH_STATE_SECONDS = 10 * 60;
const TOKEN_TIMEOUT_MS = 10_000;
const fail = () => new ApiError(400, 'Google sign-in failed');

// Ties a state to the Google client it was started with and to the browser that started it.
export const clientBinding = ({ clientId, clientSecret }: GoogleConfig, browserToken: string) =>
  createHmac('sha256', browserToken).update(clientId).update('\0').update(clientSecret).digest('hex');

// Bounded cleanup, like wallet challenges; expiry checks stay authoritative.
export async function purgeExpiredOAuthStates(now: Date): Promise<void> {
  const old = await prisma.oAuthState.findMany({ where: { expiresAt: { lte: now } }, select: { id: true }, take: 100 });
  if (old.length) await prisma.oAuthState.deleteMany({ where: { id: { in: old.map((r) => r.id) }, expiresAt: { lte: now } } });
}

export function googleAuthorizeUrl(config: GoogleConfig, { state, nonce, codeVerifier, chooseAccount = false }: { state: string; nonce: string; codeVerifier: string; chooseAccount?: boolean }): string {
  const url = new URL(config.authUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: pkceChallenge(codeVerifier), code_challenge_method: 'S256',
    ...(chooseAccount ? { prompt: 'select_account' } : {}),
  }).toString();
  return url.toString();
}

// Exchanges the code at Google's token endpoint and checks the id_token's claims (issuer, audience, nonce,
// expiry, verified email). `hostedDomain` is the Workspace `hd` claim, if any.
export async function exchangeGoogleCode(
  config: GoogleConfig, code: string, codeVerifier: string, nonce: string,
): Promise<{ identity: GoogleIdentity; hostedDomain: string | null }> {
  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  });
  if (!response.ok) throw fail();
  const body = await response.json() as { id_token?: unknown };
  if (typeof body.id_token !== 'string') throw fail();
  const parts = body.id_token.split('.');
  if (parts.length !== 3) throw fail();
  const claims: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  const identity = validateGoogleClaims(claims, { audience: config.clientId, issuers: config.issuers, nonce });
  const hd = (claims as { hd?: unknown }).hd;
  return { identity, hostedDomain: typeof hd === 'string' && hd.length > 0 ? hd : null };
}

// Google can vouch for current mailbox ownership only for Gmail and Workspace (hd) addresses, so only those
// may attach Google to an existing account found by email. `email` is already lowercased.
export const googleOwnsAddress = (email: string, hostedDomain: string | null): boolean =>
  email.endsWith('@gmail.com') || hostedDomain !== null;
