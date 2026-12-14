/** @jest-environment node */
import { requestShopperEmailCode, verifyShopperEmailCode } from '@/lib/shopper/emailSignIn';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const codes: Row[] = [];
const accounts: Row[] = [];
let sent: string | null = null;

// Two published stores of the same wallet: handle 'store-a' and 'store-a-two'.
jest.mock('@/lib/shopper/store', () => {
  const { ApiError } = jest.requireActual('@/lib/auth/http');
  const ids: Record<string, string> = { 'store-a': 'st-a', 'store-a-two': 'st-a2' };
  return { publishedStoreId: async (key: string) => { if (!ids[key]) throw new ApiError(404, 'Store not found'); return ids[key]; } };
});
jest.mock('@/lib/shopper/emailDelivery', () => ({
  shopperEmailEnabled: () => true,
  sendShopperCode: async (_email: string, code: string) => { sent = code; },
}));
jest.mock('@/lib/shopper/shopperSession', () => ({ createShopperSession: async (accountId: string) => ({ token: `session-for-${accountId}`, expiresAt: new Date() }) }));

const matches = (row: Row, where: Row): boolean => Object.entries(where).every(([key, cond]) => {
  if (key === 'store') return true; // every store here is published
  const value = row[key];
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    if ('gt' in cond) return value > cond.gt;
    if ('lt' in cond) return value < cond.lt;
    if ('lte' in cond) return value <= cond.lte;
    if ('in' in cond) return cond.in.includes(value);
    if ('equals' in cond) return String(value).toLowerCase() === String(cond.equals).toLowerCase();
  }
  return value === cond;
});

jest.mock('@/lib/db/prisma', () => {
  const shopperEmailCode = {
    count: async ({ where }: Row) => codes.filter((r) => matches(r, where)).length,
    findFirst: async ({ where }: Row) => codes.find((r) => matches(r, where)) ?? null,
    findMany: async ({ where }: Row) => codes.filter((r) => matches(r, where)),
    create: async ({ data }: Row) => { codes.push({ consumedAt: null, attempts: 0, ...data }); return data; },
    updateMany: async ({ where, data }: Row) => {
      const hit = codes.filter((r) => matches(r, where));
      for (const r of hit) {
        if (data.consumedAt) r.consumedAt = data.consumedAt;
        if (data.attempts?.increment) r.attempts += data.attempts.increment;
      }
      return { count: hit.length };
    },
    deleteMany: async () => ({ count: 0 }),
  };
  const shopperAccount = {
    findMany: async ({ where }: Row) => accounts.filter((a) => a.storeId === where.storeId && a.email.toLowerCase() === where.email.equals.toLowerCase()),
    create: async ({ data }: Row) => { const row = { id: `acc-${accounts.length + 1}`, ...data }; accounts.push(row); return row; },
  };
  const tx = { shopperEmailCode, shopperAccount };
  return { prisma: { ...tx, $transaction: async (work: (t: typeof tx) => unknown) => work(tx) } };
});

beforeEach(() => { codes.length = 0; accounts.length = 0; sent = null; });

test('a code issued for one store cannot be redeemed at another store of the same wallet', async () => {
  const browser = await requestShopperEmailCode('store-a', 'ada@example.com');
  expect(sent).toMatch(/^\d{8}$/);
  await expect(verifyShopperEmailCode('store-a-two', sent, browser)).rejects.toMatchObject({ status: 400 });
  expect(accounts).toHaveLength(0);
  expect(codes[0]).toMatchObject({ storeId: 'st-a', consumedAt: null });
});

test('the same code still signs in at the store that issued it', async () => {
  const browser = await requestShopperEmailCode('store-a', 'ada@example.com');
  await expect(verifyShopperEmailCode('store-a', sent, browser)).resolves.toBe('session-for-acc-1');
  expect(accounts).toEqual([expect.objectContaining({ storeId: 'st-a', email: 'ada@example.com' })]);
});
