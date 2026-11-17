// A small in-memory stand-in for the Prisma calls the shopper sign-in code makes.
// Test-only: it lives in __tests__ and is never imported by app code.
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function createFakeShopperDb() {
  const stores: Row[] = [
    { id: 'st-a', publicKey: 'GA', publishedAt: new Date() },
    { id: 'st-b', publicKey: 'GB', publishedAt: new Date() },
    { id: 'st-draft', publicKey: 'GD', publishedAt: null },
  ];
  const states = new Map<string, Row>();
  const accounts: Row[] = [];
  const sessions = new Map<string, Row>();
  let n = 0;
  const pick = (row: Row | undefined, select?: Row) => (row && select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : row ?? null);

  const prisma = {
    store: {
      findFirst: async ({ where }: Row) => {
        const hit = stores.find((s) => s.publicKey === where.user.publicKey && (!where.publishedAt || s.publishedAt !== null));
        return hit ? { id: hit.id } : null;
      },
      findUnique: async ({ where }: Row) => {
        const hit = stores.find((s) => s.id === where.id);
        return hit ? { user: { publicKey: hit.publicKey } } : null;
      },
    },
    oAuthState: {
      findMany: async () => [],
      create: async ({ data }: Row) => { const row = { id: `os-${++n}`, ...data }; states.set(row.id, row); return row; },
      findUnique: async ({ where }: Row) => Array.from(states.values()).find((s) => s.stateHash === where.stateHash) ?? null,
      deleteMany: async ({ where }: Row) => {
        const ids = where.id?.in ?? [where.id];
        let count = 0;
        for (const id of ids) {
          const row = states.get(id);
          if (!row) continue;
          if (where.browserHash && row.browserHash !== where.browserHash) continue;
          if (where.expiresAt?.gt && row.expiresAt <= where.expiresAt.gt) continue;
          states.delete(id); count++;
        }
        return { count };
      },
    },
    shopperAccount: {
      findUnique: async ({ where }: Row) => {
        const w = where.storeId_googleSub ?? where.storeId_email;
        return accounts.find((a) => a.storeId === w.storeId && (where.storeId_googleSub ? a.googleSub === w.googleSub : a.email === w.email)) ?? null;
      },
      create: async ({ data }: Row) => { const row = { id: `acc-${++n}`, ...data }; accounts.push(row); return row; },
      update: async ({ where, data }: Row) => { const row = accounts.find((a) => a.id === where.id)!; Object.assign(row, data); return row; },
    },
    shopperSession: {
      create: async ({ data }: Row) => { sessions.set(data.tokenHash, data); return data; },
      findFirst: async ({ where, include }: Row) => {
        const row = sessions.get(where.tokenHash);
        if (!row || row.expiresAt <= where.expiresAt.gt) return null;
        const account = accounts.find((a) => a.id === row.accountId)!;
        return { ...row, account: include ? pick(account, include.account.select) : undefined };
      },
      deleteMany: async ({ where }: Row) => ({ count: sessions.delete(where.tokenHash) ? 1 : 0 }),
    },
  };
  return { prisma, stores, states, accounts, sessions };
}

export type FakeShopperDb = ReturnType<typeof createFakeShopperDb>;
