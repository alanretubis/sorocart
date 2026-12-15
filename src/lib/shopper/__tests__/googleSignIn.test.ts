/** @jest-environment node */
import { tokenHash } from '@/lib/auth/session';
import { startGoogleSignIn, completeGoogleSignIn, SignInFailure } from '@/lib/shopper/googleSignIn';
import { createFakeShopperDb, FakeShopperDb } from './fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
let tokenResponse: { ok: boolean; body: unknown } | 'timeout';
let tokenCalls: URLSearchParams[];
const claimsFor = (nonce: string, patch: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com', aud: 'client-id', sub: 'g-1', email: 'ann@example.com', email_verified: true, name: 'Ann', nonce, exp: Math.floor(Date.now() / 1000) + 600, ...patch,
});
const idToken = (claims: unknown) => `${b64({ alg: 'none' })}.${b64(claims)}.x`;

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'secret' });
  delete process.env.GOOGLE_AUTH_URL; delete process.env.GOOGLE_TOKEN_URL; delete process.env.GOOGLE_ISSUER;
  tokenCalls = [];
  tokenResponse = { ok: true, body: {} };
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
    tokenCalls.push(new URLSearchParams(String(init?.body)));
    if (tokenResponse === 'timeout') throw new DOMException('timed out', 'TimeoutError');
    return { ok: tokenResponse.ok, status: tokenResponse.ok ? 200 : 400, json: async () => tokenResponse && (tokenResponse as { body: unknown }).body } as Response;
  }) as typeof fetch;
});

// Starts a sign-in and returns what the callback would receive.
async function begin(store = 'store-a', returnPath: unknown = '/s/store-a/about') {
  const { authorizeUrl, browserToken } = await startGoogleSignIn(store, returnPath);
  const url = new URL(authorizeUrl);
  return { url, browserToken, state: url.searchParams.get('state')!, nonce: url.searchParams.get('nonce')! };
}
const respondWith = (claims: unknown) => { tokenResponse = { ok: true, body: { id_token: idToken(claims) } }; };

describe('startGoogleSignIn', () => {
  test('refuses an unpublished or unknown store', async () => {
    await expect(startGoogleSignIn('store-draft', '/s/store-draft')).rejects.toThrow('Store not found');
    await expect(startGoogleSignIn('GZ', '/store/GZ')).rejects.toThrow('Store not found');
  });
  test('builds the Google URL with PKCE, state and nonce, and stores only hashes and a validated return path', async () => {
    const { url, browserToken, state, nonce } = await begin('store-a', '//evil.com');
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-id', redirect_uri: 'http://localhost:3000/api/shopper/auth/google/callback',
      response_type: 'code', scope: 'openid email profile', code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = Array.from(db.states.values());
    expect(row).toMatchObject({ storeId: 'st-a', stateHash: tokenHash(state), browserHash: tokenHash(browserToken), nonce, returnPath: '/s/store-a' });
    expect(JSON.stringify(row)).not.toContain(state);
    expect(JSON.stringify(row)).not.toContain(browserToken);
  });
});

describe('completeGoogleSignIn', () => {
  test('signs in a new shopper, creates one account and a session, and returns the return path', async () => {
    const s = await begin();
    respondWith(claimsFor(s.nonce));
    const result = await completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken);
    expect(result).toMatchObject({ handle: 'store-a', returnPath: '/s/store-a/about' });
    expect(db.accounts).toEqual([expect.objectContaining({ storeId: 'st-a', googleSub: 'g-1', email: 'ann@example.com', name: 'Ann' })]);
    expect(db.sessions.has(tokenHash(result.sessionToken))).toBe(true);
    expect(tokenCalls[0].get('code_verifier')).toBeTruthy();
    expect(tokenCalls[0].get('grant_type')).toBe('authorization_code');
    expect(db.states.size).toBe(0);
  });
  test.each(['OWNER_SIGN_IN', 'OWNER_LINK'])('an owner (%s) state, or one without a store, fails without a session or token request', async (kind) => {
    const s = await begin();
    respondWith(claimsFor(s.nonce));
    const [row] = Array.from(db.states.values());
    row.kind = kind;
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toBeInstanceOf(SignInFailure);
    row.kind = 'SHOPPER'; row.storeId = null;
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toBeInstanceOf(SignInFailure);
    expect(tokenCalls).toEqual([]);
    expect(db.sessions.size).toBe(0);
    expect(db.accounts).toEqual([]);
  });
  test('the start stores the state as a shopper sign-in', async () => {
    await begin();
    expect(Array.from(db.states.values())[0]).toMatchObject({ kind: 'SHOPPER' });
  });
  test('signs the same Google user in again without a second account', async () => {
    for (let i = 0; i < 2; i++) {
      const s = await begin(); respondWith(claimsFor(s.nonce));
      await completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken);
    }
    expect(db.accounts).toHaveLength(1);
  });
  test('links an existing email-only account when Google is authoritative for it', async () => {
    db.accounts.push({ id: 'pre', storeId: 'st-a', googleSub: null, email: 'ann@example.com', name: null });
    const s = await begin(); respondWith(claimsFor(s.nonce, { hd: 'example.com' }));
    await completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken);
    expect(db.accounts).toHaveLength(1);
    expect(db.accounts[0]).toMatchObject({ id: 'pre', googleSub: 'g-1', name: 'Ann' });
  });
  test('keeps an email-only account separate from a Google account with a third-party mailbox', async () => {
    db.accounts.push({ id: 'pre', storeId: 'st-a', googleSub: null, email: 'ann@example.com', name: null });
    const s = await begin(); respondWith(claimsFor(s.nonce));
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    expect(db.accounts[0].googleSub).toBeNull();
    expect(db.sessions.size).toBe(0);
  });
  test('does not hand an account linked to one Google user to a different Google user with the same email', async () => {
    // Workspace addresses can be reassigned: a new person can hold an old person's email with a different Google id.
    db.accounts.push({ id: 'pre', storeId: 'st-a', googleSub: 'old-sub', email: 'ann@example.com', name: 'Old Ann' });
    const s = await begin(); respondWith(claimsFor(s.nonce, { sub: 'new-sub' }));
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    expect(db.accounts).toHaveLength(1);
    expect(db.accounts[0]).toMatchObject({ googleSub: 'old-sub', name: 'Old Ann' });
    expect(db.sessions.size).toBe(0);
  });
  test('the same Google user on two stores gets two accounts', async () => {
    for (const key of ['store-a', 'store-b']) {
      const s = await begin(key, `/s/${key}`); respondWith(claimsFor(s.nonce));
      await completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken);
    }
    expect(db.accounts.map((a) => a.storeId).sort()).toEqual(['st-a', 'st-b']);
  });
  test('rejects an unknown state, a replayed state and an expired state', async () => {
    const s = await begin(); respondWith(claimsFor(s.nonce));
    await expect(completeGoogleSignIn({ code: 'c', state: 'nope', error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    await completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken);
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    const e = await begin(); respondWith(claimsFor(e.nonce));
    Array.from(db.states.values())[0].expiresAt = new Date(0);
    await expect(completeGoogleSignIn({ code: 'c', state: e.state, error: null }, e.browserToken)).rejects.toThrow('Google sign-in failed');
    expect(db.accounts).toHaveLength(1);
  });
  test('rejects a missing or different browser binding and keeps the state usable by its owner', async () => {
    const s = await begin(); respondWith(claimsFor(s.nonce));
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, null)).rejects.toThrow('Google sign-in failed');
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, 'f'.repeat(64))).rejects.toThrow('Google sign-in failed');
    expect(db.sessions.size).toBe(0);
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).resolves.toBeTruthy();
  });
  test.each([
    ['wrong audience', { aud: 'other' }], ['wrong issuer', { iss: 'https://evil.example' }], ['wrong nonce', { nonce: 'zzz' }],
    ['expired', { exp: 1 }], ['unverified email', { email_verified: false }], ['no sub', { sub: undefined }],
  ])('rejects a token with %s and stores nothing', async (_n, patch) => {
    const s = await begin(); respondWith(claimsFor(s.nonce, patch));
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    expect(db.accounts).toHaveLength(0);
    expect(db.sessions.size).toBe(0);
  });
  test('a denied consent fails with the store known and stores nothing', async () => {
    const s = await begin();
    await expect(completeGoogleSignIn({ code: null, state: s.state, error: 'access_denied' }, s.browserToken)).rejects.toMatchObject({ message: 'Google sign-in failed', handle: 'store-a' });
    expect(db.accounts).toHaveLength(0);
  });
  test('a token endpoint error or timeout fails cleanly', async () => {
    let s = await begin(); tokenResponse = { ok: false, body: { error: 'invalid_grant' } };
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    s = await begin(); tokenResponse = 'timeout';
    await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toThrow('Google sign-in failed');
    expect(db.accounts).toHaveLength(0);
  });
});
