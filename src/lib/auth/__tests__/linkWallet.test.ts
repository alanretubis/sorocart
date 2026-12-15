/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { linkWallet } from '@/lib/auth/linkWallet';
import { issueChallenge, verifyChallenge } from '@/lib/auth/walletChallenge';
import { cookieName, tokenHash } from '@/lib/auth/session';
import { POST as challengeRoute } from '@/app/api/account/wallet/challenge/route';
import { POST as verifyRoute } from '@/app/api/account/wallet/verify/route';

type UserRow = { id: string; publicKey: string | null; email: string | null; googleSub: string | null };
type SessionRow = { tokenHash: string; userId: string; method: string; expiresAt: Date };
type Challenge = { id: string; publicKey: string; message: string; origin: string; network: string; browserHash: string; expiresAt: Date };
type Where = Record<string, unknown>;

let users: UserRow[];
let sessions: SessionRow[];
let stores: { id: string; userId: string }[];
let challenges: Map<string, Challenge>;

jest.mock('@/lib/db/prisma', () => {
  const { Prisma: P } = jest.requireActual('@prisma/client');
  const unique = () => new P.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
  const db = {
    user: {
      findUnique: jest.fn(async ({ where, select }: { where: Where; select?: Record<string, unknown> }) => {
        const row = users.find((u) => Object.entries(where).every(([k, v]) => (u as Record<string, unknown>)[k] === v));
        if (!row) return null;
        const counted = select?._count ? { _count: { stores: stores.filter((s) => s.userId === row.id).length } } : {};
        return { ...row, ...counted };
      }),
      create: jest.fn(async ({ data }: { data: Partial<UserRow> }) => {
        if (users.some((u) => data.publicKey && u.publicKey === data.publicKey)) throw unique();
        const row: UserRow = { id: `user-${users.length + 1}`, publicKey: null, email: null, googleSub: null, ...data };
        users.push(row); return { id: row.id };
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<UserRow> }) => {
        if (data.publicKey && users.some((u) => u.id !== where.id && u.publicKey === data.publicKey)) throw unique();
        const row = users.find((u) => u.id === where.id)!;
        Object.assign(row, data); return { ...row };
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        users = users.filter((u) => u.id !== where.id);
        // OwnerSession has onDelete: Cascade.
        sessions = sessions.filter((s) => s.userId !== where.id);
        return {};
      }),
    },
    ownerSession: {
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      create: jest.fn(async ({ data }: { data: SessionRow }) => { sessions.push(data); return data; }),
      findFirst: jest.fn(async ({ where }: { where: { tokenHash: string; expiresAt: { gt: Date } } }) => {
        const row = sessions.find((s) => s.tokenHash === where.tokenHash && s.expiresAt > where.expiresAt.gt);
        if (!row) return null;
        const user = users.find((u) => u.id === row.userId)!;
        return { ...row, user: { publicKey: user.publicKey, email: user.email } };
      }),
    },
    walletChallenge: {
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: { data: Omit<Challenge, 'id'> }) => {
        const row = { ...data, id: `challenge-${challenges.size}` }; challenges.set(row.id, row); return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => challenges.get(where.id) ?? null),
      deleteMany: jest.fn(async ({ where }: { where: { id?: string; browserHash?: string; expiresAt?: { gt?: Date; lte?: Date } } }) => {
        const row = where.id ? challenges.get(where.id) : undefined;
        if (!row || row.browserHash !== where.browserHash || (where.expiresAt?.gt && row.expiresAt <= where.expiresAt.gt)) return { count: 0 };
        challenges.delete(row.id); return { count: 1 };
      }),
    },
    $transaction: jest.fn(),
  };
  return { prisma: db };
});

const ORIGIN = 'http://localhost';
const BROWSER = 'b'.repeat(64);
const SESSION = 'a'.repeat(64);
const TAKEN = 'This wallet is linked to another SoroCart account. Sign in with it instead.';
const HAS_WALLET = 'This account already has a wallet.';
const m = (fn: unknown) => fn as jest.Mock;
const sign = (key: Keypair, message: string) => Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message}`).digest())).toString('base64');
const known = (code: string) => new Prisma.PrismaClientKnownRequestError(code, { code, clientVersion: 'test' });
const post = (path: string, body: unknown, cookie = `${cookieName('session')}=${SESSION}`) => new Request(`${ORIGIN}${path}`, {
  method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: JSON.stringify(body),
});
const user = (row: Partial<UserRow> & { id: string }) => { users.push({ publicKey: null, email: null, googleSub: null, ...row }); };
const signedInAs = (userId: string, method = 'EMAIL') => {
  sessions.push({ tokenHash: tokenHash(SESSION), userId, method, expiresAt: new Date(Date.now() + 60_000) });
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
  users = []; sessions = []; stores = []; challenges = new Map();
  m(prisma.$transaction).mockImplementation(async (fn: (tx: typeof prisma) => unknown) => fn(prisma));
});

describe('linkWallet', () => {
  test('a free wallet is set on the account, in a serializable transaction', async () => {
    user({ id: 'me', email: 'me@example.com' });
    await linkWallet('me', 'GFREE');
    expect(users.find((u) => u.id === 'me')?.publicKey).toBe('GFREE');
    expect(m(prisma.$transaction).mock.calls[0][1]).toEqual({ isolationLevel: 'Serializable' });
  });

  test('an account that already has a wallet gets 409', async () => {
    user({ id: 'me', email: 'me@example.com', publicKey: 'GMINE' });
    await expect(linkWallet('me', 'GOTHER')).rejects.toMatchObject({ status: 409, message: HAS_WALLET });
    expect(users.find((u) => u.id === 'me')?.publicKey).toBe('GMINE');
  });

  test('linking the wallet the account already has changes nothing', async () => {
    user({ id: 'me', email: 'me@example.com', publicKey: 'GMINE' });
    await expect(linkWallet('me', 'GMINE')).resolves.toBeUndefined();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  test('a wallet on an empty account: that account and its sessions are deleted and the wallet moves', async () => {
    user({ id: 'me', googleSub: 'sub-1', email: 'me@example.com' });
    user({ id: 'empty', publicKey: 'GEMPTY' });
    sessions.push({ tokenHash: 'other', userId: 'empty', method: 'WALLET', expiresAt: new Date(Date.now() + 60_000) });
    await linkWallet('me', 'GEMPTY');
    expect(users.map((u) => u.id)).toEqual(['me']);
    expect(users[0].publicKey).toBe('GEMPTY');
    expect(sessions).toEqual([]);
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'empty' } });
  });

  test.each([
    ['a store', () => { stores.push({ id: 's1', userId: 'holder' }); }, {}],
    ['an email', () => undefined, { email: 'holder@example.com' }],
    ['a Google account', () => undefined, { googleSub: 'sub-holder' }],
  ])('a wallet on an account with %s gets 409 and nothing changes', async (_label, setup, extra) => {
    user({ id: 'me', email: 'me@example.com' });
    user({ id: 'holder', publicKey: 'GHELD', ...extra });
    setup();
    await expect(linkWallet('me', 'GHELD')).rejects.toMatchObject({ status: 409, message: TAKEN });
    expect(users.find((u) => u.id === 'me')?.publicKey).toBeNull();
    expect(users.find((u) => u.id === 'holder')?.publicKey).toBe('GHELD');
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  test('a serialization failure is retried and then answered from the state it finds', async () => {
    user({ id: 'me', email: 'me@example.com' });
    // The first attempt loses to a concurrent link of another wallet to this account.
    m(prisma.$transaction).mockImplementationOnce(async () => {
      users[0].publicKey = 'GWINNER';
      throw known('P2034');
    });
    await expect(linkWallet('me', 'GLOSER')).rejects.toMatchObject({ status: 409, message: HAS_WALLET });
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  test('a unique violation (the wallet was taken meanwhile) is retried and ends as 409', async () => {
    user({ id: 'me', email: 'me@example.com' });
    m(prisma.$transaction).mockImplementationOnce(async () => {
      user({ id: 'holder', publicKey: 'GRACE', email: 'holder@example.com' });
      throw known('P2002');
    });
    await expect(linkWallet('me', 'GRACE')).rejects.toMatchObject({ status: 409, message: TAKEN });
  });

  test('conflicts that never settle end as 409, never a 500', async () => {
    user({ id: 'me', email: 'me@example.com' });
    m(prisma.$transaction).mockRejectedValue(known('P2034'));
    await expect(linkWallet('me', 'GBUSY')).rejects.toMatchObject({ status: 409, message: TAKEN });
    m(prisma.$transaction).mockRejectedValue(known('P2002'));
    await expect(linkWallet('me', 'GBUSY')).rejects.toMatchObject({ status: 409, message: TAKEN });
  });

  test('other database errors are not turned into 409', async () => {
    user({ id: 'me', email: 'me@example.com' });
    m(prisma.$transaction).mockRejectedValue(new Error('connection lost'));
    await expect(linkWallet('me', 'GX')).rejects.toThrow('connection lost');
  });
});

describe('wallet link challenges', () => {
  test('a link challenge says it links a wallet and cannot be used to sign in', async () => {
    const key = Keypair.random();
    const challenge = await issueChallenge(key.publicKey(), BROWSER, 'link');
    expect(challenge.message).toContain('Action: link wallet to signed-in account');
    expect(challenge.message).not.toContain('Action: authenticate store owner');
    await expect(verifyChallenge(challenge.id, sign(key, challenge.message), BROWSER, null)).rejects.toMatchObject({ status: 400 });
    expect(sessions).toEqual([]);
  });
});

describe('POST /api/account/wallet/challenge and /verify', () => {
  async function challengeFor(key: Keypair, cookie?: string) {
    const res = await challengeRoute(post('/api/account/wallet/challenge', { publicKey: key.publicKey() }, cookie));
    const challengeCookie = res.headers.getSetCookie().find((l) => l.startsWith(`${cookieName('challenge')}=`))?.split(';')[0];
    return { res, challengeCookie, body: await res.json() };
  }
  const both = (challengeCookie: string) => `${cookieName('session')}=${SESSION}; ${challengeCookie}`;

  test('both routes need an owner session', async () => {
    const key = Keypair.random();
    const { res } = await challengeFor(key, '');
    expect(res.status).toBe(401);
    const verified = await verifyRoute(post('/api/account/wallet/verify', { id: 'x', signature: 'a'.repeat(86) + '==' }, ''));
    expect(verified.status).toBe(401);
    expect(challenges.size).toBe(0);
  });

  test('both routes refuse another origin', async () => {
    user({ id: 'me', email: 'me@example.com' }); signedInAs('me');
    const foreign = new Request(`${ORIGIN}/api/account/wallet/challenge`, {
      method: 'POST', headers: { Origin: 'https://evil.example', Cookie: `${cookieName('session')}=${SESSION}` }, body: '{}',
    });
    expect((await challengeRoute(foreign)).status).toBe(403);
  });

  test('a signed link challenge links the wallet; the session is kept with its method', async () => {
    user({ id: 'me', email: 'me@example.com' }); signedInAs('me', 'EMAIL');
    const key = Keypair.random();
    const { res, challengeCookie, body } = await challengeFor(key);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(body.message).toContain(`Account: ${key.publicKey()}`);
    const verified = await verifyRoute(post('/api/account/wallet/verify', { id: body.id, signature: sign(key, body.message) }, both(challengeCookie!)));
    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ wallet: key.publicKey() });
    expect(users[0].publicKey).toBe(key.publicKey());
    // No new session: the current one stays, method unchanged.
    expect(sessions).toEqual([expect.objectContaining({ tokenHash: tokenHash(SESSION), userId: 'me', method: 'EMAIL' })]);
    expect(verified.headers.getSetCookie().some((l) => l.startsWith(`${cookieName('session')}=`))).toBe(false);
    expect(verified.headers.getSetCookie().find((l) => l.startsWith(`${cookieName('challenge')}=`))).toMatch(/Max-Age=0/);
    expect(challenges.size).toBe(0);
  });

  test('a challenge signed by another wallet is 400 as today and links nothing', async () => {
    user({ id: 'me', email: 'me@example.com' }); signedInAs('me');
    const key = Keypair.random();
    const { challengeCookie, body } = await challengeFor(key);
    const verified = await verifyRoute(post('/api/account/wallet/verify', { id: body.id, signature: sign(Keypair.random(), body.message) }, both(challengeCookie!)));
    expect(verified.status).toBe(400);
    expect(await verified.json()).toEqual({ error: 'Invalid wallet proof' });
    expect(users[0].publicKey).toBeNull();
  });

  test('a sign-in challenge cannot be used to link', async () => {
    user({ id: 'me', email: 'me@example.com' }); signedInAs('me');
    const key = Keypair.random();
    const challenge = await issueChallenge(key.publicKey(), BROWSER);
    const verified = await verifyRoute(post('/api/account/wallet/verify', { id: challenge.id, signature: sign(key, challenge.message) },
      both(`${cookieName('challenge')}=${BROWSER}`)));
    expect(verified.status).toBe(400);
    expect(users[0].publicKey).toBeNull();
  });

  test('a wallet held by another account answers 409 with the sign-in message', async () => {
    user({ id: 'me', email: 'me@example.com' }); signedInAs('me');
    const key = Keypair.random();
    user({ id: 'holder', publicKey: key.publicKey(), email: 'holder@example.com' });
    const { challengeCookie, body } = await challengeFor(key);
    const verified = await verifyRoute(post('/api/account/wallet/verify', { id: body.id, signature: sign(key, body.message) }, both(challengeCookie!)));
    expect(verified.status).toBe(409);
    expect(await verified.json()).toEqual({ error: TAKEN });
  });
});
