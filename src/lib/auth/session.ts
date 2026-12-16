import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { setLogStore } from '@/lib/log';
import { ApiError } from './http';
import { firstStoreOf } from '@/lib/stores/queries';
import { ensureFirstStore } from '@/lib/stores/create';
import { ACCOUNT_CHANGED, ACCOUNT_CHANGED_MESSAGE, ACCOUNT_HEADER } from '@/lib/ownerFetch';
import type { Owner } from './ownerSession';

export type { Owner } from './ownerSession';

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

// Whether the request was sent to the app's public address. Read from the Host header: behind a proxy or in a container,
// request.url has the address the server listens on (such as 0.0.0.0:3000) instead.
function sentToApp(request: Request, origin: string): boolean {
  const { protocol, host } = new URL(origin);
  const sent = request.headers.get('host') ?? new URL(request.url).host;
  try { return new URL(`${protocol}//${sent}`).host === host; } catch { return false; }
}

export function requireOrigin(request: Request): void {
  const origin = appOrigin();
  if (!sentToApp(request, origin) || request.headers.get('origin') !== origin) {
    throw new ApiError(403, 'Request origin is not allowed');
  }
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new ApiError(403, 'Request origin is not allowed');
}

// `cart-<storeId>` is a guest's cart in one store; plain `cart` is the single guest cart cookie used before stores had their own.
// `admin-browser` marks a browser a platform admin confirmed with an emailed code; it outlives the session and sign-out.
export type CookieKind = 'session' | 'admin-browser' | 'challenge' | 'shopper' | 'oauth' | 'email-code' | 'owner-email-code' | 'cart' | `cart-${string}`;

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

// 'strict' by default. Shopper cookies, and an owner session set on the return from Google, use 'lax': that
// return is a top-level navigation from another site, which 'strict' would drop.
export function setAuthCookie(response: NextResponse, kind: CookieKind, value: string, maxAge: number, sameSite: 'strict' | 'lax' = 'strict') {
  response.cookies.set(cookieName(kind), value, {
    httpOnly: true, secure: appOrigin().startsWith('https:'), sameSite, path: '/', maxAge,
  });
}

// The signed-in owner account, or null. Expired rows are unusable at once, before any cleanup removes them.
export async function getOwner(request: Request): Promise<(Owner & { expiresAt: Date }) | null> {
  const token = readCookie(request, 'session');
  if (!token) return null;
  const row = await prisma.ownerSession.findFirst({
    where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } },
    select: { userId: true, method: true, expiresAt: true, user: { select: { publicKey: true, email: true } } },
  });
  if (!row) return null;
  return { userId: row.userId, wallet: row.user.publicKey, email: row.user.email, method: row.method, expiresAt: row.expiresAt };
}

type OwnedStore = { owner: Owner; storeId: string };

const STORE_NOT_FOUND = 'Store not found.';
// Longer than any id Prisma generates; such a value is looked up nowhere.
const MAX_STORE_ID_LENGTH = 64;

// Origin (on anything but GET/HEAD) and owner session, however it started. Routes call it before reading a
// body, so a caller without a session or from another origin gets 401/403 and never a body error. A page that
// names the account it is working as (ACCOUNT_HEADER) is refused when the session is another account's, before
// anything is read or written; without the header the session alone decides. Every helper below that takes a
// request comes through here.
export async function requireOwner(request: Request): Promise<Owner> {
  if (!['GET', 'HEAD'].includes(request.method)) requireOrigin(request);
  const owner = await getOwner(request);
  if (!owner) throw new ApiError(401, 'Sign in to continue.');
  const workingAs = request.headers.get(ACCOUNT_HEADER);
  if (workingAs !== null && workingAs !== owner.userId) throw new ApiError(409, ACCOUNT_CHANGED_MESSAGE, ACCOUNT_CHANGED);
  return { userId: owner.userId, wallet: owner.wallet, email: owner.email, method: owner.method };
}

// A storeId the account does not own, an unknown one and a malformed one all give the same 404, so the
// answer never says whether a store exists. Ownership is decided by the session account and storeId only;
// a wallet or publicKey sent by the client is never consulted.
async function ownedStoreId(owner: Owner, storeId: unknown): Promise<string> {
  if (typeof storeId !== 'string' || !storeId || storeId.length > MAX_STORE_ID_LENGTH) throw new ApiError(404, STORE_NOT_FOUND);
  const store = await prisma.store.findFirst({ where: { id: storeId, userId: owner.userId }, select: { id: true } });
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

// The request's log line says which store it was about.
const named = (owned: OwnedStore): OwnedStore => { setLogStore(owned.storeId); return owned; };

// A store the account owns. Without a storeId (undefined): the account's first store, or 404 if it has none.
export async function resolveOwnedStore(owner: Owner, storeId: unknown): Promise<OwnedStore> {
  if (storeId !== undefined) return named({ owner, storeId: await ownedStoreId(owner, storeId) });
  const first = await firstStoreOf(owner.userId);
  if (!first) throw new ApiError(404, STORE_NOT_FOUND);
  return named({ owner, storeId: first.id });
}

// For the first-save routes only (layout save, product create, payment settings): without a storeId the
// account's first store, created if it has none (no wallet needed). `storeName` (the name in the save, if
// it has one) suggests a created store's handle.
export async function resolveStoreOrFirst(owner: Owner, storeId: unknown, storeName?: string): Promise<OwnedStore> {
  if (storeId !== undefined) return named({ owner, storeId: await ownedStoreId(owner, storeId) });
  const first = storeName === undefined ? await ensureFirstStore(owner.userId) : await ensureFirstStore(owner.userId, storeName);
  return named({ owner, storeId: first.id });
}

// Session plus store, for requests whose storeId is not in a body (GET/HEAD query).
export async function requireOwnedStore(request: Request, storeId: unknown): Promise<OwnedStore> {
  return resolveOwnedStore(await requireOwner(request), storeId);
}

// For owner reads (GET/HEAD): like requireOwnedStore, but without a storeId an account that has no store yet
// gets storeId null, so the read can answer as for an empty store. An explicit storeId it does not own is 404.
export async function ownedStoreIfAny(request: Request, storeId: unknown): Promise<{ owner: Owner; storeId: string | null }> {
  const owner = await requireOwner(request);
  return { owner, storeId: await resolveStoreIfAny(owner, storeId) };
}

// A store the account owns; without a storeId, its first store or null if it has none (an explicit storeId it
// does not own is 404). For routes that answer an account with no store with their own message.
export async function resolveStoreIfAny(owner: Owner, storeId: unknown): Promise<string | null> {
  const found = storeId !== undefined ? await ownedStoreId(owner, storeId) : (await firstStoreOf(owner.userId))?.id ?? null;
  setLogStore(found);
  return found;
}
