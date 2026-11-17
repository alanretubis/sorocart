import { createHash } from 'node:crypto';
import { ApiError } from '@/lib/auth/http';

const fail = () => new ApiError(400, 'Google sign-in failed');

export const pkceChallenge = (verifier: string): string =>
  createHash('sha256').update(verifier).digest('base64url');

export interface ExpectedClaims { audience: string; issuers: string[]; nonce: string; now?: Date }
export interface GoogleIdentity { sub: string; email: string; name: string | null }

// The token comes straight from Google's token endpoint over TLS, so its claims
// are checked but its signature is not (OpenID Connect Core 3.1.3.7).
export function validateGoogleClaims(claims: unknown, expected: ExpectedClaims): GoogleIdentity {
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw fail();
  const c = claims as Record<string, unknown>;
  const now = (expected.now ?? new Date()).getTime() / 1000;
  const audiences = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (typeof c.iss !== 'string' || !expected.issuers.includes(c.iss)) throw fail();
  if (!audiences.includes(expected.audience)) throw fail();
  if (typeof c.nonce !== 'string' || c.nonce !== expected.nonce) throw fail();
  if (typeof c.exp !== 'number' || c.exp <= now) throw fail();
  if (c.email_verified !== true) throw fail();
  if (typeof c.sub !== 'string' || c.sub.length === 0 || c.sub.length > 255) throw fail();
  if (typeof c.email !== 'string' || c.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw fail();
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, 100) : '';
  return { sub: c.sub, email: c.email, name: name || null };
}
