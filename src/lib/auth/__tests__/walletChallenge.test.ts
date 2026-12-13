/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { issueChallenge, verifyChallenge, signedMessageHash } from '@/lib/auth/walletChallenge';
import { cookieName, getSession, requireOrigin, requireOwnedStore, tokenHash } from '@/lib/auth/session';
import { POST as issue } from '@/app/api/auth/challenge/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as status } from '@/app/api/auth/session/route';
import { apiRoute, readJson } from '@/lib/auth/http';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  walletChallenge: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  walletSession: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  store: { findFirst: jest.fn() },
  $transaction: jest.fn(),
} }));

type Challenge = { id: string; publicKey: string; message: string; origin: string; network: string; browserHash: string; expiresAt: Date };
type Session = { tokenHash: string; publicKey: string; expiresAt: Date };
let challenges: Map<string, Challenge>;
let sessions: Map<string, Session>;
const browser = 'b'.repeat(64);
const req = (path: string, data?: unknown, cookie = '', origin = 'http://localhost') => new Request(`http://localhost/api/auth/${path}`, {
  method: data === undefined ? 'GET' : 'POST', headers: { Origin: origin, Cookie: cookie },
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});
const sign = (key: Keypair, message: string) => Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message}`).digest())).toString('base64');

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet';
  challenges = new Map(); sessions = new Map();
  (prisma.walletChallenge.findMany as jest.Mock).mockResolvedValue([]);
  (prisma.walletSession.findMany as jest.Mock).mockResolvedValue([]);
  (prisma.walletChallenge.create as jest.Mock).mockImplementation(({ data }) => {
    const row = { ...data, id: `challenge-${challenges.size}` } as Challenge; challenges.set(row.id, row); return row;
  });
  (prisma.walletChallenge.findUnique as jest.Mock).mockImplementation(({ where }) => challenges.get(where.id) ?? null);
  (prisma.walletChallenge.deleteMany as jest.Mock).mockImplementation(({ where }) => {
    const row = challenges.get(where.id);
    if (!row || row.expiresAt <= (where.expiresAt?.gt ?? new Date(0)) || row.browserHash !== where.browserHash) return { count: 0 };
    challenges.delete(row.id); return { count: 1 };
  });
  (prisma.walletSession.findFirst as jest.Mock).mockImplementation(({ where }) => {
    const row = sessions.get(where.tokenHash); return row && row.expiresAt > where.expiresAt.gt ? row : null;
  });
  (prisma.walletSession.create as jest.Mock).mockImplementation(({ data }) => { sessions.set(data.tokenHash, data); return data; });
  (prisma.walletSession.deleteMany as jest.Mock).mockImplementation(({ where }) => ({ count: sessions.delete(where.tokenHash) ? 1 : 0 }));
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
});

test('SEP-53 public reference signature verifies without embedding a private key', () => {
  // Published SEP-53 ASCII test vector. No seed/private key is needed.
  const key = Keypair.fromPublicKey('GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L');
  const signature = Buffer.from('fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==', 'base64');
  expect(key.verify(signedMessageHash('Hello, World!'), signature)).toBe(true);
  expect(key.verify(signedMessageHash('Hello, world!'), signature)).toBe(false);
});

test('challenge binds address, origin, purpose, network and expiry; session stores only a token hash', async () => {
  const key = Keypair.random();
  const challenge = await issueChallenge(key.publicKey(), browser);
  for (const text of [key.publicKey(), 'Origin: http://localhost', 'Network: testnet', 'Action: authenticate store owner', 'Expires at:']) expect(challenge.message).toContain(text);
  const result = await verifyChallenge(challenge.id, sign(key, challenge.message), browser, null);
  expect(result.publicKey).toBe(key.publicKey());
  expect(challenges.size).toBe(0);
  expect(sessions.has(result.token)).toBe(false);
  expect(sessions.get(tokenHash(result.token))?.publicKey).toBe(key.publicKey());
  await expect(verifyChallenge(challenge.id, sign(key, challenge.message), browser, null)).rejects.toMatchObject({ status: 400 });
});

test('concurrent proof replays yield one successful session', async () => {
  const key = Keypair.random(); const challenge = await issueChallenge(key.publicKey(), browser);
  const results = await Promise.allSettled([0, 1].map(() => verifyChallenge(challenge.id, sign(key, challenge.message), browser, null)));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(sessions.size).toBe(1);
});

test.each(['wrong-key', 'wrong-message', 'wrong-browser', 'expired', 'wrong-origin', 'wrong-network'] as const)('%s proof is rejected without creating a session', async (attack) => {
  const key = Keypair.random(); const challenge = await issueChallenge(key.publicKey(), browser);
  const signature = sign(attack === 'wrong-key' ? Keypair.random() : key, attack === 'wrong-message' ? 'different message' : challenge.message);
  if (attack === 'expired') challenge.expiresAt = new Date(0);
  if (attack === 'wrong-origin') challenge.origin = 'https://evil.example';
  if (attack === 'wrong-network') challenge.network = 'mainnet';
  await expect(verifyChallenge(challenge.id, signature, attack === 'wrong-browser' ? 'c'.repeat(64) : browser, null)).rejects.toMatchObject({ status: 400 });
  expect(sessions.size).toBe(0);
});

test('session cookies are HttpOnly and logout revokes the server session', async () => {
  const key = Keypair.random();
  const issued = await issue(req('challenge', { publicKey: key.publicKey() }));
  expect(issued.status).toBe(200);
  expect(issued.headers.get('cache-control')).toContain('no-store');
  const challengeCookie = issued.headers.get('set-cookie')!.split(';')[0];
  expect(issued.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  const challenge = await issued.json();
  const verified = await verify(req('verify', { id: challenge.id, signature: sign(key, challenge.message) }, challengeCookie));
  expect(verified.status).toBe(200);
  const token = /sorocart-session=([a-f0-9]{64})/.exec(verified.headers.get('set-cookie')!)![1];
  const cookie = `sorocart-session=${token}`;
  expect(await (await status(req('session', undefined, cookie))).json()).toHaveProperty('publicKey', key.publicKey());
  // The session wallet owns store s1 only.
  (prisma.store.findFirst as jest.Mock).mockImplementation(async ({ where }: { where: { id: string; user: { publicKey: string } } }) =>
    (where.id === 's1' && where.user.publicKey === key.publicKey() ? { id: 's1' } : null));
  expect(await requireOwnedStore(req('session', undefined, cookie), 's1')).toEqual({ wallet: key.publicKey(), storeId: 's1' });
  await expect(requireOwnedStore(req('session', undefined, cookie), 's-foreign')).rejects.toMatchObject({ status: 404, message: 'Store not found.' });
  expect((await logout(req('logout', {}, cookie))).status).toBe(200);
  expect(await getSession(req('session', undefined, cookie))).toBeNull();
});

test('missing, expired and duplicate cookies never authenticate', async () => {
  const token = 'a'.repeat(64); sessions.set(tokenHash(token), { publicKey: Keypair.random().publicKey(), tokenHash: tokenHash(token), expiresAt: new Date(0) });
  for (const cookie of ['', `sorocart-session=${token}`, `sorocart-session=${token}; sorocart-session=${token}`]) {
    await expect(requireOwnedStore(req('session', undefined, cookie), 's1')).rejects.toMatchObject({ status: 401 });
  }
});

test('canonical origin and fetch metadata are checked; HTTPS uses host-only secure cookies', () => {
  expect(() => requireOrigin(req('challenge', {}, '', 'https://evil.example'))).toThrow();
  expect(() => requireOrigin(new Request('http://localhost/api/auth/logout', { method: 'POST' }))).toThrow();
  expect(() => requireOrigin(new Request('http://localhost/api/auth/logout', { method: 'POST', headers: { Origin: 'http://localhost', 'Sec-Fetch-Site': 'cross-site' } }))).toThrow();
  process.env.NEXTAUTH_URL = 'https://store.example';
  expect(cookieName('session')).toBe('__Host-sorocart-session');
});

test('authentication rejects missing browser binding, unsupported addresses and malformed/oversized bodies', async () => {
  expect((await issue(req('challenge', { publicKey: 'not-a-key' }))).status).toBe(400);
  expect((await verify(req('verify', { id: 'x', signature: 'a'.repeat(88) }))).status).toBe(400);
  const malformed = new Request('http://localhost/api/auth/challenge', { method: 'POST', headers: { Origin: 'http://localhost' }, body: '{' });
  expect((await issue(malformed)).status).toBe(400);
  expect((await issue(req('challenge', { pad: 'x'.repeat(9000) }))).status).toBe(413);
  expect((await issue(req('challenge', { publicKey: Keypair.random().publicKey() }, '', 'https://evil.example'))).status).toBe(403);
});

test('readJson bounds actual streamed bytes rather than trusting Content-Length', async () => {
  const parse = apiRoute(async (request: Request) => { await readJson(request, 8); return new Response('ok'); });
  const response = await parse(new Request('http://localhost', { method: 'POST', body: '123456789', headers: { 'Content-Length': '1' } }));
  expect(response.status).toBe(413);
  expect(response.headers.get('cache-control')).toContain('no-store');
});
