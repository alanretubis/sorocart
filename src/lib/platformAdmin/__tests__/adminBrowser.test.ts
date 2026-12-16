/** @jest-environment node */
import { tokenHash } from '@/lib/auth/session';
import { confirmAdminBrowser } from '../adminBrowser';

type Row = { tokenHash: string; userId: string; confirmedAt: Date; expiresAt: Date };
const rows: Row[] = [];
jest.mock('@/lib/db/prisma', () => {
  const adminBrowser = {
    create: async ({ data }: { data: Row }) => { rows.push(data); return data; },
    deleteMany: async ({ where }: { where: { OR: ({ tokenHash?: string; expiresAt?: { lte: Date } })[] } }) => {
      const gone = (row: Row) => where.OR.some((c) => (c.tokenHash !== undefined && c.tokenHash === row.tokenHash) || (c.expiresAt && row.expiresAt <= c.expiresAt.lte));
      rows.splice(0, rows.length, ...rows.filter((row) => !gone(row)));
    },
  };
  return { prisma: {
    adminBrowser,
    platformAdmin: { findUnique: async ({ where }: { where: { userId: string } }) => (where.userId === 'admin' ? { userId: 'admin' } : null) },
  } };
});

const DAY = 86_400_000;
beforeEach(() => { rows.length = 0; });

test('confirms an admin browser for 30 days and stores only the hash of its token', async () => {
  const token = await confirmAdminBrowser('admin', null);
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ tokenHash: tokenHash(token!), userId: 'admin' });
  expect(rows[0].expiresAt.getTime() - rows[0].confirmedAt.getTime()).toBe(30 * DAY);
  expect(Math.abs(rows[0].confirmedAt.getTime() - Date.now())).toBeLessThan(5_000);
});

test('confirms nothing for an account that is not an admin', async () => {
  await expect(confirmAdminBrowser('owner', null)).resolves.toBeNull();
  expect(rows).toHaveLength(0);
});

test("a new code replaces this browser's old token, clears expired ones and leaves other browsers confirmed", async () => {
  const old = await confirmAdminBrowser('admin', null);
  const other = await confirmAdminBrowser('admin', null);
  rows.push({ tokenHash: 'expired', userId: 'admin', confirmedAt: new Date(0), expiresAt: new Date(1) });
  const next = await confirmAdminBrowser('admin', old);
  expect(rows.map((row) => row.tokenHash).sort()).toEqual([tokenHash(other!), tokenHash(next!)].sort());
});
