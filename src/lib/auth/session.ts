import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from './http';
import { firstStoreOf } from '@/lib/stores/queries';
import { ensureFirstStore } from '@/lib/stores/create';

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

// `cart-<storeId>` is a guest's cart in one store; plain `cart` is the single guest cart cookie used before stores had their own.
export type CookieKind = 'session' | 'challenge' | 'shopper' | 'oauth' | 'email-code' | 'cart' | `cart-${string}`;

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

type OwnedStore = { wallet: string; storeId: string };

const STORE_NOT_FOUND = 'Store not found.';
// Longer than any id Prisma generates; such a value is looked up nowhere.
const MAX_STORE_ID_LENGTH = 64;

// Origin (on anything but GET/HEAD) and wallet session. Routes call it before reading a body, so a caller
// without a session or from another origin gets 401/403 and never a body error.
export async function requireOwnerSession(request: Request): Promise<string> {
  if (!['GET', 'HEAD'].includes(request.method)) requireOrigin(request);
  const session = await getSession(request);
  if (!session) throw new ApiError(401, 'Verify your wallet to continue.');
  return session.publicKey;
}

// A storeId the wallet does not own, an unknown one and a malformed one all give the same 404, so the
// answer never says whether a store exists. Ownership is decided by the session wallet and storeId only;
// a publicKey sent by the client is never consulted.
async function ownedStoreId(wallet: string, storeId: unknown): Promise<string> {
  if (typeof storeId !== 'string' || !storeId || storeId.length > MAX_STORE_ID_LENGTH) throw new ApiError(404, STORE_NOT_FOUND);
  const store = await prisma.store.findFirst({ where: { id: storeId, user: { publicKey: wallet } }, select: { id: true } });
  if (!store) throw new ApiError(404, STORE_NOT_FOUND);
  return store.id;
}

// The `storeId` of a GET or HEAD request: undefined when the query has none (an empty value is present).
export function queryStoreId(request: Request): string | undefined {
  return new URL(request.url).searchParams.get('storeId') ?? undefined;
}

// The `storeId` of a write (POST/PUT/PATCH/DELETE), which is read from the body only. A storeId sent only in
// the query would otherwise be ignored and the write would go to the first store, so that is a 400.
export function bodyStoreId(request: Request, body: Record<string, unknown>): unknown {
  if (body.storeId === undefined && queryStoreId(request) !== undefined) {
    throw new ApiError(400, 'Send storeId in the request body.');
  }
  return body.storeId;
}

// A store `wallet` owns. Without a storeId (undefined): the wallet's first store, or 404 if it has none.
export async function resolveOwnedStore(wallet: string, storeId: unknown): Promise<OwnedStore> {
  if (storeId !== undefined) return { wallet, storeId: await ownedStoreId(wallet, storeId) };
  const first = await firstStoreOf(wallet);
  if (!first) throw new ApiError(404, STORE_NOT_FOUND);
  return { wallet, storeId: first.id };
}

// For the first-save routes only (layout save, product create, payment settings): without a storeId the
// wallet's first store, created if the wallet has none. `storeName` (the name in the save, if it has one)
// suggests a created store's handle.
export async function resolveStoreOrFirst(wallet: string, storeId: unknown, storeName?: string): Promise<OwnedStore> {
  if (storeId !== undefined) return { wallet, storeId: await ownedStoreId(wallet, storeId) };
  const first = storeName === undefined ? await ensureFirstStore(wallet) : await ensureFirstStore(wallet, storeName);
  return { wallet, storeId: first.id };
}

// Session plus store, for requests whose storeId is not in a body (GET/HEAD query).
export async function requireOwnedStore(request: Request, storeId: unknown): Promise<OwnedStore> {
  return resolveOwnedStore(await requireOwnerSession(request), storeId);
}

export async function ownedStoreOrFirst(request: Request, storeId: unknown): Promise<OwnedStore> {
  return resolveStoreOrFirst(await requireOwnerSession(request), storeId);
}

// For owner reads (GET/HEAD): like requireOwnedStore, but without a storeId a wallet that has no store yet
// gets storeId null, so the read can answer as for an empty store. An explicit storeId it does not own is 404.
export async function ownedStoreIfAny(request: Request, storeId: unknown): Promise<{ wallet: string; storeId: string | null }> {
  const wallet = await requireOwnerSession(request);
  return { wallet, storeId: await resolveStoreIfAny(wallet, storeId) };
}

// A store `wallet` owns; without a storeId, its first store or null if it has none (an explicit storeId it does
// not own is 404). For routes that answer a wallet with no store with their own message.
export async function resolveStoreIfAny(wallet: string, storeId: unknown): Promise<string | null> {
  if (storeId !== undefined) return ownedStoreId(wallet, storeId);
  return (await firstStoreOf(wallet))?.id ?? null;
}
