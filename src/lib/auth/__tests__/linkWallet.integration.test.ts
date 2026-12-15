/** @jest-environment node */
// Opt in only after explicit authorization to write the isolated sorocart_test database:
// OWNER_DB_TEST_URL="$E2E_DATABASE_URL" node_modules/.bin/jest src/lib/auth/__tests__/linkWallet.integration.test.ts
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { linkWallet } from '../linkWallet';

jest.mock('@/lib/db/prisma', () => {
  const value = process.env.OWNER_DB_TEST_URL;
  if (!value) return { prisma: {} };
  const { PrismaClient } = jest.requireActual('@prisma/client');
  const { assertTestDatabaseUrl } = jest.requireActual('../../../../tests/e2e/helpers/test-db-url');
  return { prisma: new PrismaClient({ datasources: { db: { url: assertTestDatabaseUrl(value) } } }) };
});
const suite = process.env.OWNER_DB_TEST_URL ? describe : describe.skip;

suite('linking a wallet on real PostgreSQL (guarded opt-in)', () => {
  const tag = `LINK-RACE-${randomBytes(8).toString('hex')}`;
  const wallet = (n: number) => `${tag}-W${n}`;
  const userIds: string[] = [];
  const account = async (data: { email?: string; publicKey?: string } = {}) => {
    const row = await prisma.user.create({ data, select: { id: true } });
    userIds.push(row.id);
    return row.id;
  };
  const statuses = (results: PromiseSettledResult<void>[]) => results.map((r) => (r.status === 'fulfilled' ? 200 : (r.reason as { status?: number }).status));

  afterAll(async () => {
    await prisma.ownerSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  test('concurrent links of two wallets to one account: one succeeds, one 409', async () => {
    for (let round = 0; round < 5; round++) {
      const me = await account({ email: `${tag}-a${round}@example.test` });
      const results = await Promise.allSettled([linkWallet(me, wallet(round * 2)), linkWallet(me, wallet(round * 2 + 1))]);
      expect(statuses(results).sort()).toEqual([200, 409]);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason.message).toMatch(/^(This account already has a wallet\.|This wallet is linked to another SoroCart account\. Sign in with it instead\.)$/);
      const linked = await prisma.user.findUniqueOrThrow({ where: { id: me }, select: { publicKey: true } });
      expect([wallet(round * 2), wallet(round * 2 + 1)]).toContain(linked.publicKey);
    }
  });

  test('the same wallet to two accounts concurrently: one succeeds, one 409', async () => {
    for (let round = 0; round < 5; round++) {
      const a = await account({ email: `${tag}-b${round}@example.test` });
      const b = await account({ email: `${tag}-c${round}@example.test` });
      const shared = wallet(100 + round);
      const results = await Promise.allSettled([linkWallet(a, shared), linkWallet(b, shared)]);
      expect(statuses(results).sort()).toEqual([200, 409]);
      expect(await prisma.user.count({ where: { publicKey: shared } })).toBe(1);
    }
  });

  test('a wallet on an empty account, linked by two accounts concurrently: one succeeds, one 409', async () => {
    for (let round = 0; round < 5; round++) {
      const a = await account({ email: `${tag}-e${round}@example.test` });
      const b = await account({ email: `${tag}-f${round}@example.test` });
      const empty = await account({ publicKey: wallet(300 + round) });
      const results = await Promise.allSettled([linkWallet(a, wallet(300 + round)), linkWallet(b, wallet(300 + round))]);
      expect(statuses(results).sort()).toEqual([200, 409]);
      expect(await prisma.user.findUnique({ where: { id: empty } })).toBeNull();
      expect(await prisma.user.count({ where: { publicKey: wallet(300 + round) } })).toBe(1);
    }
  });

  test('a wallet on an empty account moves and the empty account and its sessions are deleted', async () => {
    const me = await account({ email: `${tag}-d@example.test` });
    const empty = await account({ publicKey: wallet(200) });
    await prisma.ownerSession.create({ data: { tokenHash: `${tag}-session`, userId: empty, method: 'WALLET', expiresAt: new Date(Date.now() + 60_000) } });
    await linkWallet(me, wallet(200));
    expect(await prisma.user.findUnique({ where: { id: empty } })).toBeNull();
    expect(await prisma.ownerSession.count({ where: { tokenHash: `${tag}-session` } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: me } })).publicKey).toBe(wallet(200));
  });
});
