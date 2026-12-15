/** @jest-environment node */
import { cookieName, tokenHash } from '@/lib/auth/session';
import { POST as start } from '@/app/api/shopper/auth/google/start/route';
import { GET as callback } from '@/app/api/shopper/auth/google/callback/route';
import { GET as status } from '@/app/api/shopper/session/route';
import { POST as logout } from '@/app/api/shopper/logout/route';
import { createFakeShopperDb, FakeShopperDb, WALLET_A } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
let lastNonce = '';
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const ORIGIN = 'http://localhost:3000';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const post = (path: string, body?: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, {
  method: 'POST', headers: { Origin: ORIGIN, ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
});
const cookieFrom = (res: Response, kind: 'shopper' | 'oauth') => {
  const line = res.headers.getSetCookie().find((c) => c.startsWith(`${cookieName(kind)}=`));
  return { line, value: line?.split(';')[0].split('=')[1] ?? '' };
};

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.assign(process.env, { NEXTAUTH_URL: ORIGIN, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'secret' });
  global.fetch = jest.fn(async () => {
    const nonce = lastNonce;
    const claims = { iss: 'https://accounts.google.com', aud: 'client-id', sub: 'g-1', email: 'ann@example.com', email_verified: true, name: 'Ann', nonce, exp: Math.floor(Date.now() / 1000) + 600 };
    return { ok: true, status: 200, json: async () => ({ id_token: `${b64({})}.${b64(claims)}.x` }) } as Response;
  }) as typeof fetch;
});

async function signIn(key = 'store-a') {
  const res = await start(post('/api/shopper/auth/google/start', { store: key, returnPath: `/s/${key}/about` }));
  const { authorizeUrl } = await res.json();
  const state = new URL(authorizeUrl).searchParams.get('state')!;
  lastNonce = new URL(authorizeUrl).searchParams.get('nonce')!;
  const oauth = cookieFrom(res, 'oauth');
  const cb = await callback(new Request(`${ORIGIN}/api/shopper/auth/google/callback?code=c&state=${state}`, { headers: { Cookie: `${cookieName('oauth')}=${oauth.value}` } }));
  return { res, state, oauth, cb };
}

test('start returns the Google URL and sets a Lax HttpOnly oauth cookie, privately', async () => {
  const { res, oauth } = await signIn();
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  expect(oauth.line).toMatch(/HttpOnly/i);
  expect(oauth.line).toMatch(/SameSite=lax/i);
  expect(oauth.value).toMatch(/^[a-f0-9]{64}$/);
});

test('start refuses an unpublished store and a foreign Origin', async () => {
  expect((await start(post('/api/shopper/auth/google/start', { store: 'store-draft' }))).status).toBe(404);
  expect((await start(post('/api/shopper/auth/google/start', { store: 'store-a' }, { Origin: 'https://evil.example' }))).status).toBe(403);
});

test('start reports a clear 503 when Google is not configured', async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  const res = await start(post('/api/shopper/auth/google/start', { store: 'store-a' }));
  expect(res.status).toBe(503);
  expect((await res.json()).error).toBe("Shopper sign-in isn't set up for this site.");
});

test('a successful callback redirects to the return path, sets the shopper cookie and clears the oauth cookie', async () => {
  const { cb } = await signIn();
  expect(cb.status).toBe(307);
  expect(new URL(cb.headers.get('location')!).pathname).toBe('/s/store-a/about');
  expect(cb.headers.get('Cache-Control')).toBe('private, no-store');
  expect(cookieFrom(cb, 'shopper').line).toMatch(/HttpOnly.*SameSite=lax|SameSite=lax.*HttpOnly/i);
  expect(cookieFrom(cb, 'oauth').line).toMatch(/Max-Age=0/i);
});

test('session reports the signed-in account for its own store only', async () => {
  const { cb } = await signIn();
  const c = `${cookieName('shopper')}=${cookieFrom(cb, 'shopper').value}`;
  const own = await status(new Request(`${ORIGIN}/api/shopper/session?store=store-a`, { headers: { Cookie: c } }));
  expect(await own.json()).toEqual({ account: { name: 'Ann', email: 'ann@example.com' }, googleSignInEnabled: true });
  const other = await status(new Request(`${ORIGIN}/api/shopper/session?store=store-b`, { headers: { Cookie: c } }));
  expect(await other.json()).toEqual({ account: null, googleSignInEnabled: true });
  const anon = await status(new Request(`${ORIGIN}/api/shopper/session?store=store-a`));
  expect(await anon.json()).toEqual({ account: null, googleSignInEnabled: true });
  expect(own.headers.get('Cache-Control')).toBe('private, no-store');
});

test('callback failures redirect to the store with signin=failed and create nothing', async () => {
  const res = await start(post('/api/shopper/auth/google/start', { store: 'store-a' }));
  const state = new URL((await res.json()).authorizeUrl).searchParams.get('state')!;
  const denied = await callback(new Request(`${ORIGIN}/api/shopper/auth/google/callback?error=access_denied&state=${state}`, { headers: { Cookie: `${cookieName('oauth')}=${cookieFrom(res, 'oauth').value}` } }));
  expect(denied.status).toBe(307);
  expect(new URL(denied.headers.get('location')!).pathname + new URL(denied.headers.get('location')!).search).toBe('/s/store-a?signin=failed');
  expect(db.accounts).toHaveLength(0);
  const unknown = await callback(new Request(`${ORIGIN}/api/shopper/auth/google/callback?code=c&state=nope`));
  expect(new URL(unknown.headers.get('location')!).pathname).toBe('/');
  expect(cookieFrom(unknown, 'shopper').line).toBeUndefined();
});

test('logout deletes the session, clears the cookie and rejects a foreign Origin', async () => {
  const { cb } = await signIn();
  const value = cookieFrom(cb, 'shopper').value;
  expect((await logout(post('/api/shopper/logout', undefined, { Origin: 'https://evil.example', Cookie: `${cookieName('shopper')}=${value}` }))).status).toBe(403);
  expect(db.sessions.has(tokenHash(value))).toBe(true);
  const res = await logout(post('/api/shopper/logout', undefined, { Cookie: `${cookieName('shopper')}=${value}` }));
  expect(res.status).toBe(200);
  expect(db.sessions.size).toBe(0);
  expect(cookieFrom(res, 'shopper').line).toMatch(/Max-Age=0/i);
});

test('a sign-in on the wallet\'s first store is signed out on its second store, which signs in on its own', async () => {
  const { cb } = await signIn('store-a');
  const first = `${cookieName('shopper')}=${cookieFrom(cb, 'shopper').value}`;
  const second = await status(new Request(`${ORIGIN}/api/shopper/session?store=store-a-two`, { headers: { Cookie: first } }));
  expect((await second.json()).account).toBeNull();
  // The old store=<wallet> is the first store.
  const legacy = await status(new Request(`${ORIGIN}/api/shopper/session?store=${WALLET_A}`, { headers: { Cookie: first } }));
  expect((await legacy.json()).account).toEqual({ name: 'Ann', email: 'ann@example.com' });

  const other = await signIn('store-a-two');
  expect(new URL(other.cb.headers.get('location')!).pathname).toBe('/s/store-a-two/about');
  expect(db.accounts.map((a) => a.storeId).sort()).toEqual(['st-a', 'st-a2']);
});

test('a return path in another store falls back to the signing-in store\'s home', async () => {
  const res = await start(post('/api/shopper/auth/google/start', { store: 'store-a-two', returnPath: '/s/store-a/cart' }));
  expect(res.status).toBe(200);
  expect(Array.from(db.states.values())[0].returnPath).toBe('/s/store-a-two');
});

test('the session offers emailed codes only when a sender is set and email sign-in is not turned off', async () => {
  const before = { ...process.env };
  const offered = async () => (await (await status(new Request(`${ORIGIN}/api/shopper/session?store=store-a`))).json()).emailSignInEnabled;
  try {
    process.env.SHOPPER_EMAIL_FROM = 'shop@example.com';
    process.env.RESEND_API_KEY = 'test';
    expect(await offered()).toBe(true);
    process.env.NEXT_PUBLIC_EMAIL_SIGN_IN = 'off';
    expect(await offered()).toBeUndefined();
  } finally { process.env = before; }
});
