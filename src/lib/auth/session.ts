import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from './http';

export const CHALLENGE_SECONDS = 5 * 60;
export const SESSION_SECONDS = 12 * 60 * 60;
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const randomToken = () => randomBytes(32).toString('hex');

export function appOrigin(): string {
  const value = process.env.NEXTAUTH_URL;
  if (!value) throw new Error('Application origin is not configured');
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid application origin');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('HTTPS is required');
  return url.origin;
}

export function requireOrigin(request: Request): void {
  const origin = appOrigin();
  if (new URL(request.url).origin !== origin || request.headers.get('origin') !== origin) {
    throw new ApiError(403, 'Request origin is not allowed');
  }
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new ApiError(403, 'Request origin is not allowed');
}

export type CookieKind = 'session' | 'challenge' | 'shopper' | 'oauth' | 'email-code' | 'cart';

export function cookieName(kind: CookieKind): string {
  return `${appOrigin().startsWith('https:') ? '__Host-' : ''}sorocart-${kind}`;
}

export function readCookie(request: Request, kind: CookieKind): string | null {
  const name = cookieName(kind);
  const parts = (request.headers.get('cookie') ?? '').split(';').map((s) => s.trim());
  const matches = parts.filter((s) => s.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

// Shopper cookies use 'lax': the return from Google is a top-level navigation, which 'strict' would drop.
export function setAuthCookie(response: NextResponse, kind: CookieKind, value: string, maxAge: number, sameSite: 'strict' | 'lax' = 'strict') {
  response.cookies.set(cookieName(kind), value, {
    httpOnly: true, secure: appOrigin().startsWith('https:'), sameSite, path: '/', maxAge,
  });
}

export async function getSession(request: Request) {
  const token = readCookie(request, 'session');
  if (!token) return null;
  return prisma.walletSession.findFirst({ where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } } });
}

export async function requireStoreOwner(request: Request, claimedKey?: unknown): Promise<string> {
  if (!['GET', 'HEAD'].includes(request.method)) requireOrigin(request);
  const session = await getSession(request);
  if (!session) throw new ApiError(401, 'Verify your wallet to continue.');
  if (claimedKey !== undefined && claimedKey !== session.publicKey) throw new ApiError(403, 'This store belongs to another wallet.');
  return session.publicKey;
}
