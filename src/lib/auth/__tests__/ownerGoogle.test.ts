/** @jest-environment node */
import { completeOwnerGoogle, OwnerGoogleFailure, startOwnerGoogle } from '@/lib/auth/ownerGoogle';
import { tokenHash } from '@/lib/auth/session';
import { completeGoogleSignIn, SignInFailure } from '@/lib/shopper/googleSignIn';

type Where = Record<string, unknown>;
type StateRow = {
  id: string; kind: string; storeId: string | null; userId: string | null; stateHash: string; nonce: string; codeVerifier: string;
  googleClientBinding: string | null; returnPath: string; browserHash: string; expiresAt: Date;
};
type UserRow = { id: string; publicKey: string | null; email: string | null; googleSub: string | null };
type SessionRow = { tokenHash: string; userId: string; method: string; expiresAt: Date };
const states: StateRow[] = [];
const users: UserRow[] = [];
const sessions: SessionRow[] = [];
// codeVerifier -> nonce of every state ever started, so the fake token endpoint can answer after the state is consumed.
const issued = new Map<string, string>();

const matches = (row: object, where: Where): boolean => Object.entries(where).every(([key, cond]) => {
  const value = (row as Record<string, unknown>)[key];
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    const c = cond as { gt?: Date; lte?: Date; in?: unknown[] };
    if (c.in) return c.in.includes(value);
    if (c.gt !== undefined) return Number(value) > Number(c.gt);
    if (c.lte !== undefined) return Number(value) <= Number(c.lte);
  }
  return value === cond;
});

jest.mock('@/lib/db/prisma', () => {
  const { Prisma } = jest.requireActual('@prisma/client');
  const unique = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
  const taken = (data: Partial<UserRow>, except?: UserRow) => users.some((u) => u !== except &&
    ((data.email != null && u.email === data.email) || (data.googleSub != null && u.googleSub === data.googleSub)));
  const oAuthState = {
    findUnique: async ({ where }: { where: Where }) => { const r = states.find((s) => matches(s, where)); return r ? { ...r } : null; },
    findMany: async ({ where }: { where: Where }) => states.filter((s) => matches(s, where)).map((s) => ({ id: s.id })),
    create: async ({ data }: { data: Omit<StateRow, 'id' | 'kind' | 'storeId' | 'userId' | 'googleClientBinding'> & Partial<StateRow> }) => {
      const row: StateRow = { id: `state-${states.length + 1}-${Math.random()}`, kind: 'SHOPPER', storeId: null, userId: null, googleClientBinding: null, ...data };
      states.push(row); issued.set(row.codeVerifier, row.nonce); return { ...row };
    },
    deleteMany: async ({ where }: { where: Where }) => {
      const keep = states.filter((s) => !matches(s, where));
      const count = states.length - keep.length;
      states.splice(0, states.length, ...keep);
      return { count };
    },
  };
  const user = {
    findUnique: async ({ where }: { where: Where }) => { const r = users.find((u) => matches(u, where)); return r ? { ...r } : null; },
    create: async ({ data }: { data: Partial<UserRow> }) => {
      if (taken(data)) throw unique();
      const row: UserRow = { id: `user-${users.length + 1}`, publicKey: null, email: null, googleSub: null, ...data };
      users.push(row); return { ...row };
    },
    updateMany: async ({ where, data }: { where: Where; data: Partial<UserRow> }) => {
      const hit = users.filter((u) => matches(u, where));
      for (const u of hit) if (taken(data, u)) throw unique();
      for (const u of hit) Object.assign(u, data);
      return { count: hit.length };
    },
  };
  const ownerSession = { create: async ({ data }: { data: SessionRow }) => { sessions.push(data); return data; } };
  return { prisma: { oAuthState, user, ownerSession } };
});

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
let tokenCalls: URLSearchParams[];
let claimsPatch: Record<string, unknown>;
let tokenFails: boolean;

beforeEach(() => {
  states.length = 0; users.length = 0; sessions.length = 0;
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'secret' });
  delete process.env.GOOGLE_AUTH_URL; delete process.env.GOOGLE_TOKEN_URL; delete process.env.GOOGLE_ISSUER;
  tokenCalls = []; claimsPatch = {}; tokenFails = false;
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body));
    tokenCalls.push(form);
    const nonce = issued.get(form.get('code_verifier') ?? '');
    const claims = {
      iss: 'https://accounts.google.com', aud: 'client-id', sub: 'g-1', email: 'owner@example.com', email_verified: true,
      name: 'Owner', nonce, exp: Math.floor(Date.now() / 1000) + 600, ...claimsPatch,
    };
    return { ok: !tokenFails, status: tokenFails ? 400 : 200, json: async () => ({ id_token: `${b64({ alg: 'none' })}.${b64(claims)}.x` }) } as Response;
  }) as typeof fetch;
});

// Starts a flow and returns what the callback would receive. The fake token endpoint answers with the
// started state's nonce, so the claims check passes unless a test patches it.
async function begin(purpose: 'sign-in' | 'link' | 'admin' = 'sign-in', userId?: string) {
  const { authorizeUrl, browserToken } = await startOwnerGoogle(purpose, userId);
  const url = new URL(authorizeUrl);
  return { url, browserToken, state: url.searchParams.get('state')! };
}
const complete = (s: { state: string; browserToken: string }, code: string | null = 'c', error: string | null = null) =>
  completeOwnerGoogle({ code, state: s.state, error }, s.browserToken);
const failed = { returnPath: '/?signin=failed' };
const user = (patch: Partial<UserRow>) => { const row = { id: `pre-${users.length + 1}`, publicKey: null, email: null, googleSub: null, ...patch }; users.push(row); return row; };

describe('startOwnerGoogle', () => {
  test('builds the Google URL with the owner callback, PKCE, state and nonce, and stores only hashes', async () => {
    const { url, browserToken, state } = await begin();
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-id', redirect_uri: 'http://localhost:3000/api/auth/google/callback',
      response_type: 'code', scope: 'openid email profile', code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({ kind: 'OWNER_SIGN_IN', storeId: null, userId: null, stateHash: tokenHash(state), browserHash: tokenHash(browserToken), returnPath: '/' });
    expect(states[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(states[0].expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    expect(JSON.stringify(states[0])).not.toContain(state);
    expect(JSON.stringify(states[0])).not.toContain(browserToken);
  });
  test('a link is bound to the account and returns to /?account=linked', async () => {
    await begin('link', 'user-9');
    expect(states[0]).toMatchObject({ kind: 'OWNER_LINK', userId: 'user-9', returnPath: '/?account=linked' });
  });
  test('a link without an account, or an unknown purpose, is refused before anything is stored', async () => {
    await expect(startOwnerGoogle('link')).rejects.toMatchObject({ status: 401 });
    await expect(startOwnerGoogle('other' as 'link', 'user-9')).rejects.toMatchObject({ status: 400 });
    expect(states).toHaveLength(0);
  });
  test('without platform Google credentials it is 503', async () => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    await expect(startOwnerGoogle('sign-in')).rejects.toMatchObject({ status: 503 });
  });
});

describe('a sign-in from the admin page', () => {
  test('is an ordinary Google session that returns to /admin', async () => {
    const s = await begin('admin');
    expect(states[0]).toMatchObject({ kind: 'OWNER_SIGN_IN', userId: null, returnPath: '/admin' });
    await expect(complete(s)).resolves.toMatchObject({ returnPath: '/admin', sessionToken: expect.any(String) });
    expect(sessions[0].method).toBe('GOOGLE');
  });
  test('returns to /admin when it is cancelled or fails', async () => {
    const cancelled = await begin('admin');
    await expect(complete(cancelled, null, 'access_denied')).rejects.toMatchObject({ returnPath: '/admin?signin=failed' });
    const refused = await begin('admin');
    tokenFails = true;
    await expect(complete(refused)).rejects.toMatchObject({ returnPath: '/admin?signin=failed' });
    expect(sessions).toHaveLength(0);
  });
});

describe('state', () => {
  test('is consumed once: a replay fails', async () => {
    const s = await begin();
    await expect(complete(s)).resolves.toMatchObject({ returnPath: '/' });
    await expect(complete(s)).rejects.toMatchObject(failed);
    expect(sessions).toHaveLength(1);
  });
  test('is bound to the browser that started it, and stays usable by that browser', async () => {
    const s = await begin();
    await expect(completeOwnerGoogle({ code: 'c', state: s.state, error: null }, null)).rejects.toMatchObject(failed);
    await expect(completeOwnerGoogle({ code: 'c', state: s.state, error: null }, 'f'.repeat(64))).rejects.toMatchObject(failed);
    expect(sessions).toHaveLength(0);
    await expect(complete(s)).resolves.toMatchObject({ returnPath: '/' });
  });
  test('expires after 10 minutes', async () => {
    const s = await begin();
    states[0].expiresAt = new Date(Date.now() - 1);
    await expect(complete(s)).rejects.toMatchObject(failed);
    expect(tokenCalls).toEqual([]);
    expect(sessions).toHaveLength(0);
  });
  test('an unknown state fails', async () => {
    await begin();
    await expect(completeOwnerGoogle({ code: 'c', state: 'nope', error: null }, 'a'.repeat(64))).rejects.toMatchObject(failed);
  });
  test('an OWNER state used on the shopper callback fails and a SHOPPER state used on the owner callback fails', async () => {
    for (const purpose of ['sign-in', 'link'] as const) {
      const s = await begin(purpose, 'user-9');
      await expect(completeGoogleSignIn({ code: 'c', state: s.state, error: null }, s.browserToken)).rejects.toBeInstanceOf(SignInFailure);
    }
    const shopper = 'e'.repeat(64);
    const browser = 'd'.repeat(64);
    states.push({ id: 'shop', kind: 'SHOPPER', storeId: 'st-a', userId: null, stateHash: tokenHash(shopper), nonce: 'n', codeVerifier: 'v',
      googleClientBinding: null, returnPath: '/s/a', browserHash: tokenHash(browser), expiresAt: new Date(Date.now() + 60_000) });
    await expect(completeOwnerGoogle({ code: 'c', state: shopper, error: null }, browser)).rejects.toMatchObject(failed);
    expect(states.find((s) => s.id === 'shop')).toBeTruthy(); // a shopper's state is not used up by the owner callback
    expect(tokenCalls).toEqual([]);
    expect(sessions).toHaveLength(0);
    expect(users).toHaveLength(0);
  });
});

describe('sign-in', () => {
  test('a new Google user gets an account with email and googleSub, and an owner session with method GOOGLE', async () => {
    const s = await begin();
    const result = await complete(s);
    expect(result.returnPath).toBe('/');
    expect(users).toEqual([expect.objectContaining({ email: 'owner@example.com', googleSub: 'g-1', publicKey: null })]);
    expect(sessions).toEqual([expect.objectContaining({ tokenHash: tokenHash(result.sessionToken!), userId: users[0].id, method: 'GOOGLE' })]);
    expect(tokenCalls[0].get('redirect_uri')).toBe('http://localhost:3000/api/auth/google/callback');
    expect(tokenCalls[0].get('code_verifier')).toBeTruthy();
    expect(states).toHaveLength(0);
  });
  test('finds the account by googleSub first, whatever its email', async () => {
    const pre = user({ googleSub: 'g-1', email: 'old@example.com', publicKey: 'GABC' });
    const result = await complete(await begin());
    expect(sessions[0]).toMatchObject({ tokenHash: tokenHash(result.sessionToken!), userId: pre.id });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: 'old@example.com', googleSub: 'g-1' });
  });
  test('attaches Google to an account found by email when the address is Gmail', async () => {
    const pre = user({ email: 'owner@gmail.com', publicKey: 'GABC' });
    claimsPatch = { email: 'owner@gmail.com' };
    await complete(await begin());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: pre.id, googleSub: 'g-1' });
    expect(sessions[0]).toMatchObject({ userId: pre.id, method: 'GOOGLE' });
  });
  test('attaches Google to an account found by email when Google hosts the domain (hd claim)', async () => {
    const pre = user({ email: 'owner@example.com' });
    claimsPatch = { hd: 'example.com' };
    await complete(await begin());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: pre.id, googleSub: 'g-1' });
  });
  test('a case-variant Google email finds the account by its normalized email', async () => {
    const pre = user({ email: 'owner@example.com' });
    claimsPatch = { email: 'Owner@Example.com', hd: 'example.com' };
    await complete(await begin());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: pre.id, email: 'owner@example.com', googleSub: 'g-1' });
  });
  test('a new account stores the normalized email', async () => {
    claimsPatch = { email: 'New.Owner@Example.COM' };
    await complete(await begin());
    expect(users[0]).toMatchObject({ email: 'new.owner@example.com', googleSub: 'g-1' });
  });
  test('an account found by email with a third-party mailbox (no hd, not Gmail) is not taken over', async () => {
    user({ email: 'owner@example.com' });
    await expect(complete(await begin())).rejects.toMatchObject(failed);
    expect(users).toHaveLength(1);
    expect(users[0].googleSub).toBeNull();
    expect(sessions).toHaveLength(0);
  });
  test('an account found by email with another googleSub is never relinked', async () => {
    user({ email: 'owner@example.com', googleSub: 'old-sub' });
    claimsPatch = { hd: 'example.com' };
    await expect(complete(await begin())).rejects.toMatchObject(failed);
    expect(users).toHaveLength(1);
    expect(users[0].googleSub).toBe('old-sub');
    expect(sessions).toHaveLength(0);
  });
  test('an unverified email claim fails and stores nothing', async () => {
    claimsPatch = { email_verified: false };
    await expect(complete(await begin())).rejects.toMatchObject(failed);
    expect(users).toHaveLength(0);
    expect(sessions).toHaveLength(0);
  });
  test.each([
    ['wrong audience', { aud: 'other' }], ['wrong issuer', { iss: 'https://evil.example' }], ['wrong nonce', { nonce: 'zzz' }],
    ['expired', { exp: 1 }], ['no sub', { sub: undefined }],
  ])('a token with %s fails and stores nothing', async (_n, patch) => {
    claimsPatch = patch;
    await expect(complete(await begin())).rejects.toMatchObject(failed);
    expect(users).toHaveLength(0);
    expect(sessions).toHaveLength(0);
  });
  test('a denied consent or a token endpoint error fails', async () => {
    await expect(complete(await begin(), null, 'access_denied')).rejects.toMatchObject(failed);
    tokenFails = true;
    await expect(complete(await begin())).rejects.toMatchObject(failed);
    expect(users).toHaveLength(0);
  });
  test('failures are OwnerGoogleFailure', async () => {
    await expect(completeOwnerGoogle({ code: 'c', state: 'nope', error: null }, null)).rejects.toBeInstanceOf(OwnerGoogleFailure);
  });
});

describe('link', () => {
  test('adds googleSub and the Google email to a wallet-only account, without a session', async () => {
    const pre = user({ publicKey: 'GABC' });
    const result = await complete(await begin('link', pre.id));
    expect(result).toEqual({ returnPath: '/?account=linked' });
    expect(users[0]).toMatchObject({ id: pre.id, publicKey: 'GABC', email: 'owner@example.com', googleSub: 'g-1' });
    expect(sessions).toHaveLength(0);
  });
  test('adds googleSub to an account whose email matches the Google email (case-insensitive)', async () => {
    const pre = user({ email: 'owner@example.com' });
    claimsPatch = { email: 'OWNER@example.com' };
    await expect(complete(await begin('link', pre.id))).resolves.toEqual({ returnPath: '/?account=linked' });
    expect(users[0]).toMatchObject({ email: 'owner@example.com', googleSub: 'g-1' });
  });
  test('linking the Google account the account already has succeeds unchanged', async () => {
    const pre = user({ email: 'owner@example.com', googleSub: 'g-1' });
    await expect(complete(await begin('link', pre.id))).resolves.toEqual({ returnPath: '/?account=linked' });
    expect(users).toEqual([pre]);
  });
  test('an account email different from the Google email goes to /?account=email-mismatch', async () => {
    const pre = user({ email: 'me@example.com', publicKey: 'GABC' });
    await expect(complete(await begin('link', pre.id))).rejects.toMatchObject({
      status: 409, message: 'Use the Google account for your SoroCart email.', returnPath: '/?account=email-mismatch',
    });
    expect(users[0]).toMatchObject({ email: 'me@example.com', googleSub: null });
  });
  test('a Google email used by another account goes to /?account=email-taken', async () => {
    const pre = user({ publicKey: 'GABC' });
    user({ email: 'owner@example.com' });
    await expect(complete(await begin('link', pre.id))).rejects.toMatchObject({
      status: 409, message: 'This email is already used by another SoroCart account.', returnPath: '/?account=email-taken',
    });
    expect(users[0]).toMatchObject({ email: null, googleSub: null });
  });
  test('a Google account already linked to another account goes to /?account=email-taken', async () => {
    const pre = user({ publicKey: 'GABC' });
    user({ email: 'someone@example.com', googleSub: 'g-1' });
    await expect(complete(await begin('link', pre.id))).rejects.toMatchObject({ status: 409, returnPath: '/?account=email-taken' });
    expect(users[0]).toMatchObject({ email: null, googleSub: null });
  });
  test('an account with another googleSub is never relinked', async () => {
    const pre = user({ email: 'owner@example.com', googleSub: 'old-sub' });
    await expect(complete(await begin('link', pre.id))).rejects.toMatchObject(failed);
    expect(users[0].googleSub).toBe('old-sub');
  });
  test('an unverified email claim fails and changes nothing', async () => {
    const pre = user({ publicKey: 'GABC' });
    claimsPatch = { email_verified: false };
    await expect(complete(await begin('link', pre.id))).rejects.toMatchObject(failed);
    expect(users[0]).toMatchObject({ email: null, googleSub: null });
  });
  test('a deleted account fails', async () => {
    await expect(complete(await begin('link', 'gone'))).rejects.toMatchObject(failed);
    expect(users).toHaveLength(0);
    expect(sessions).toHaveLength(0);
  });
});
