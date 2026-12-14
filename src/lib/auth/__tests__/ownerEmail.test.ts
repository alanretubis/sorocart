/** @jest-environment node */
import { requestOwnerEmailCode, verifyOwnerEmailCode } from '@/lib/auth/ownerEmail';
import { tokenHash } from '@/lib/auth/session';

type Where = Record<string, unknown>;
type CodeRow = {
  browserHash: string; email: string; userId: string | null; codeHash: string;
  sentAt: Date; expiresAt: Date; consumedAt: Date | null; attempts: number;
};
type UserRow = { id: string; publicKey: string | null; email: string | null; googleSub: string | null };
type SessionRow = { tokenHash: string; userId: string; method: string; expiresAt: Date };
type Mail = { to: string[]; subject: string; text: string; idempotencyKey: string };
const codes: CodeRow[] = [];
const users: UserRow[] = [];
const sessions: SessionRow[] = [];
let mails: Mail[] = [];
// When set, the next email lookup misses: another request takes the email after this one has looked.
let raceNextEmailLookup = false;

type Range = { gt?: Date; lt?: number; lte?: Date };
const matches = (row: object, where: Where): boolean => Object.entries(where).every(([key, cond]) => {
  const value = (row as Record<string, unknown>)[key];
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    const range = cond as Range;
    // Dates and numbers both compare by Number(): a Date is its time in milliseconds.
    if (range.gt !== undefined) return Number(value) > Number(range.gt);
    if (range.lt !== undefined) return Number(value) < range.lt;
    if (range.lte !== undefined) return Number(value) <= Number(range.lte);
  }
  return value === cond;
});

jest.mock('@/lib/db/prisma', () => {
  const { Prisma } = jest.requireActual('@prisma/client');
  const unique = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
  const ownerEmailCode = {
    count: async ({ where }: { where: Where }) => codes.filter((r) => matches(r, where)).length,
    findFirst: async ({ where }: { where: Where }) => codes.find((r) => matches(r, where)) ?? null,
    create: async ({ data }: { data: Omit<CodeRow, 'consumedAt' | 'attempts'> }) => { codes.push({ consumedAt: null, attempts: 0, ...data }); return data; },
    updateMany: async ({ where, data }: { where: Where; data: { consumedAt?: Date; attempts?: { increment: number } } }) => {
      const hit = codes.filter((r) => matches(r, where));
      for (const r of hit) {
        if (data.consumedAt) r.consumedAt = data.consumedAt;
        if (data.attempts) r.attempts += data.attempts.increment;
      }
      return { count: hit.length };
    },
    deleteMany: async ({ where }: { where: Where }) => {
      const keep = codes.filter((r) => !matches(r, where));
      const count = codes.length - keep.length;
      codes.splice(0, codes.length, ...keep);
      return { count };
    },
  };
  const user = {
    findUnique: async ({ where }: { where: Where }) => {
      if ('email' in where && raceNextEmailLookup) { raceNextEmailLookup = false; return null; }
      const row = users.find((u) => matches(u, where));
      return row ? { ...row } : null;
    },
    create: async ({ data }: { data: { email: string } }) => {
      if (users.some((u) => u.email === data.email)) throw unique();
      const row: UserRow = { id: `user-${users.length + 1}`, publicKey: null, googleSub: null, ...data };
      users.push(row); return { ...row };
    },
    updateMany: async ({ where, data }: { where: Where; data: { email: string } }) => {
      if (users.some((u) => u.email === data.email && !matches(u, where))) throw unique();
      const hit = users.filter((u) => matches(u, where));
      for (const u of hit) Object.assign(u, data);
      return { count: hit.length };
    },
  };
  const ownerSession = { create: async ({ data }: { data: SessionRow }) => { sessions.push(data); return data; } };
  const tx = { ownerEmailCode, user, ownerSession };
  // Like a real transaction, a throw rolls back every write made inside it.
  const $transaction = async (work: (t: typeof tx) => unknown) => {
    const saved = { codes: codes.map((r) => ({ ...r })), users: users.map((u) => ({ ...u })) };
    try {
      return await work(tx);
    } catch (error) {
      codes.splice(0, codes.length, ...saved.codes);
      users.splice(0, users.length, ...saved.users);
      throw error;
    }
  };
  return { prisma: { ...tx, $transaction } };
});

const sentCode = () => /is (\d{8})\./.exec(mails.at(-1)!.text)![1];
const otherBrowser = 'b'.repeat(64);

beforeEach(() => {
  codes.length = 0; users.length = 0; sessions.length = 0; mails = []; raceNextEmailLookup = false;
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', SHOPPER_EMAIL_FROM: 'SoroCart <codes@example.com>', RESEND_API_KEY: 'key' });
  global.fetch = jest.fn(async (_url: unknown, init: RequestInit) => {
    mails.push({ ...JSON.parse(String(init.body)), idempotencyKey: (init.headers as Record<string, string>)['Idempotency-Key'] });
    return { ok: true } as Response;
  }) as typeof fetch;
});

test('request stores an HMAC, never the code', async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const code = sentCode();
  expect(code).toMatch(/^\d{8}$/);
  expect(codes).toHaveLength(1);
  const row = codes[0];
  expect(row.browserHash).toBe(tokenHash(browser));
  expect(row.codeHash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(row)).not.toContain(code);
  expect(row.expiresAt.getTime() - row.sentAt.getTime()).toBe(600_000);
  expect(row).toMatchObject({ email: 'owner@example.com', userId: null });
});

test('the email text equals the owner copy', async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const code = sentCode();
  expect(mails).toEqual([expect.objectContaining({
    to: ['owner@example.com'],
    subject: 'Your SoroCart sign-in code',
    text: `Your SoroCart sign-in code is ${code}. It expires in 10 minutes.`,
    idempotencyKey: tokenHash(browser),
  })]);
});

test('an invalid email is refused before anything is stored or sent', async () => {
  await expect(requestOwnerEmailCode('not-an-email')).rejects.toMatchObject({ status: 400, message: 'Enter a valid email address.' });
  await expect(requestOwnerEmailCode(42)).rejects.toMatchObject({ status: 400 });
  expect(codes).toHaveLength(0);
  expect(mails).toHaveLength(0);
});

describe('limits', () => {
  const limited = { status: 429, message: 'Too many code requests. Please wait before trying again.' };
  const seed = (email: string, ageMs: number) => {
    const sentAt = new Date(Date.now() - ageMs);
    codes.push({ browserHash: `seed-${codes.length}`, email, userId: null, codeHash: 'x', sentAt, expiresAt: sentAt, consumedAt: null, attempts: 0 });
  };

  test('a second code for an address within a minute is 429', async () => {
    await requestOwnerEmailCode('owner@example.com');
    await expect(requestOwnerEmailCode('Owner@Example.com')).rejects.toMatchObject(limited);
    expect(mails).toHaveLength(1);
  });

  test('the 9th code for an address in a day is 429', async () => {
    for (let i = 0; i < 8; i++) seed('owner@example.com', (i + 2) * 60 * 60 * 1000);
    await expect(requestOwnerEmailCode('owner@example.com')).rejects.toMatchObject(limited);
    codes.splice(0, 1);
    await expect(requestOwnerEmailCode('owner@example.com')).resolves.toMatch(/^[a-f0-9]{64}$/);
  });

  test('the 201st code platform-wide in 10 minutes is 429', async () => {
    for (let i = 0; i < 200; i++) seed(`owner${i}@example.com`, 5 * 60 * 1000);
    await expect(requestOwnerEmailCode('new@example.com')).rejects.toMatchObject(limited);
    codes.forEach((row) => { row.sentAt = new Date(Date.now() - 11 * 60 * 1000); });
    await expect(requestOwnerEmailCode('new@example.com')).resolves.toMatch(/^[a-f0-9]{64}$/);
  });
});

test('verify with a right code signs into the account with that email, creating it if missing', async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const created = await verifyOwnerEmailCode(sentCode(), browser);
  expect(users).toEqual([expect.objectContaining({ id: created.userId, email: 'owner@example.com' })]);

  users.length = 0;
  users.push({ id: 'existing', publicKey: 'GWALLET', email: 'owner@example.com', googleSub: null });
  codes.length = 0;
  const again = await requestOwnerEmailCode('owner@example.com');
  await expect(verifyOwnerEmailCode(sentCode(), again)).resolves.toEqual({ userId: 'existing' });
  expect(users).toHaveLength(1);
  // The library never creates a session; the route does.
  expect(sessions).toHaveLength(0);
});

test('a code is single use', async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const code = sentCode();
  await verifyOwnerEmailCode(code, browser);
  await expect(verifyOwnerEmailCode(code, browser)).rejects.toMatchObject({ status: 400 });
});

test('Owner@Example.com and owner@example.com reach one account', async () => {
  const first = await requestOwnerEmailCode('Owner@Example.com ');
  expect(codes[0].email).toBe('owner@example.com');
  const a = await verifyOwnerEmailCode(sentCode(), first);
  codes[0].sentAt = new Date(Date.now() - 2 * 60 * 1000);
  const second = await requestOwnerEmailCode('owner@example.com');
  const b = await verifyOwnerEmailCode(sentCode(), second);
  expect(b).toEqual(a);
  expect(users).toEqual([expect.objectContaining({ email: 'owner@example.com' })]);
});

test('5 wrong codes then the right one is 400', async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const code = sentCode();
  const wrong = code === '12345678' ? '87654321' : '12345678';
  for (let i = 0; i < 5; i++) {
    await expect(verifyOwnerEmailCode(wrong, browser)).rejects.toMatchObject({ status: 400, message: 'That code is invalid or expired. Request a new code if needed.' });
  }
  await expect(verifyOwnerEmailCode(code, browser)).rejects.toMatchObject({ status: 400, message: 'That code is invalid or expired. Request a new code if needed.' });
  expect(users).toHaveLength(0);
});

test("another browser's cookie, no cookie, a malformed code and an expired code are 400", async () => {
  const browser = await requestOwnerEmailCode('owner@example.com');
  const code = sentCode();
  await expect(verifyOwnerEmailCode(code, otherBrowser)).rejects.toMatchObject({ status: 400 });
  await expect(verifyOwnerEmailCode(code, null)).rejects.toMatchObject({ status: 400 });
  await expect(verifyOwnerEmailCode(Number(code), browser)).rejects.toMatchObject({ status: 400 });
  await expect(verifyOwnerEmailCode(`${code}0`, browser)).rejects.toMatchObject({ status: 400 });
  codes[0].expiresAt = new Date(Date.now() - 1);
  await expect(verifyOwnerEmailCode(code, browser)).rejects.toMatchObject({ status: 400 });
  expect(users).toHaveLength(0);
});

describe('linking (linkUserId)', () => {
  beforeEach(() => { users.push({ id: 'wallet-account', publicKey: 'GWALLET', email: null, googleSub: null }); });

  test('success sets the email on that account and creates no session', async () => {
    const browser = await requestOwnerEmailCode(' Owner@Example.com', 'wallet-account');
    expect(codes[0]).toMatchObject({ userId: 'wallet-account', email: 'owner@example.com' });
    await expect(verifyOwnerEmailCode(sentCode(), browser, 'wallet-account')).resolves.toEqual({ userId: 'wallet-account' });
    expect(users).toEqual([expect.objectContaining({ id: 'wallet-account', publicKey: 'GWALLET', email: 'owner@example.com' })]);
    expect(sessions).toHaveLength(0);
  });

  test('an email used by another account is 409 and changes nothing', async () => {
    users.push({ id: 'other', publicKey: null, email: 'owner@example.com', googleSub: null });
    const browser = await requestOwnerEmailCode('owner@example.com', 'wallet-account');
    await expect(verifyOwnerEmailCode(sentCode(), browser, 'wallet-account'))
      .rejects.toMatchObject({ status: 409, message: 'This email is already used by another SoroCart account.' });
    expect(users.find((u) => u.id === 'wallet-account')!.email).toBeNull();
    expect(sessions).toHaveLength(0);
  });

  test('an account that already has the same email succeeds unchanged', async () => {
    users[0].email = 'owner@example.com';
    const browser = await requestOwnerEmailCode('Owner@Example.com ', 'wallet-account');
    await expect(verifyOwnerEmailCode(sentCode(), browser, 'wallet-account')).resolves.toEqual({ userId: 'wallet-account' });
    expect(users).toEqual([{ id: 'wallet-account', publicKey: 'GWALLET', email: 'owner@example.com', googleSub: null }]);
    expect(sessions).toHaveLength(0);
  });

  test("an account that has a different email is 409 'This account already has an email.' and keeps it", async () => {
    users[0].email = 'first@example.com';
    const browser = await requestOwnerEmailCode('second@example.com', 'wallet-account');
    const code = sentCode();
    await expect(verifyOwnerEmailCode(code, browser, 'wallet-account'))
      .rejects.toMatchObject({ status: 409, message: 'This account already has an email.' });
    expect(users).toEqual([{ id: 'wallet-account', publicKey: 'GWALLET', email: 'first@example.com', googleSub: null }]);
    expect(sessions).toHaveLength(0);
    // The code was used up by the refusal.
    await expect(verifyOwnerEmailCode(code, browser, 'wallet-account')).rejects.toMatchObject({ status: 400 });
  });

  test('a link that loses the race for the email is 409 and uses up the code', async () => {
    users.push({ id: 'other', publicKey: null, email: 'owner@example.com', googleSub: null });
    const browser = await requestOwnerEmailCode('owner@example.com', 'wallet-account');
    const code = sentCode();
    raceNextEmailLookup = true;
    await expect(verifyOwnerEmailCode(code, browser, 'wallet-account'))
      .rejects.toMatchObject({ status: 409, message: 'This email is already used by another SoroCart account.' });
    expect(users.find((u) => u.id === 'wallet-account')!.email).toBeNull();
    expect(codes[0].consumedAt).toBeInstanceOf(Date);
    await expect(verifyOwnerEmailCode(code, browser, 'wallet-account')).rejects.toMatchObject({ status: 400 });
  });

  test('a sign-in that loses the race for the email signs into the account that won', async () => {
    users.push({ id: 'other', publicKey: null, email: 'race@example.com', googleSub: null });
    const browser = await requestOwnerEmailCode('race@example.com');
    raceNextEmailLookup = true;
    await expect(verifyOwnerEmailCode(sentCode(), browser)).resolves.toEqual({ userId: 'other' });
    expect(users.filter((u) => u.email === 'race@example.com')).toHaveLength(1);
  });

  test('a sign-in code cannot link, and a link code cannot sign in or link another account', async () => {
    const signIn = await requestOwnerEmailCode('owner@example.com');
    await expect(verifyOwnerEmailCode(sentCode(), signIn, 'wallet-account')).rejects.toMatchObject({ status: 400 });
    codes.length = 0;
    const link = await requestOwnerEmailCode('owner@example.com', 'wallet-account');
    const code = sentCode();
    await expect(verifyOwnerEmailCode(code, link)).rejects.toMatchObject({ status: 400 });
    await expect(verifyOwnerEmailCode(code, link, 'someone-else')).rejects.toMatchObject({ status: 400 });
    expect(users).toEqual([expect.objectContaining({ id: 'wallet-account', email: null })]);
  });
});

test('the email path never produces an account without an identity', async () => {
  const browser = await requestOwnerEmailCode('a@example.com');
  await verifyOwnerEmailCode(sentCode(), browser);
  users.push({ id: 'wallet-account', publicKey: 'GWALLET', email: null, googleSub: null });
  const link = await requestOwnerEmailCode('b@example.com', 'wallet-account');
  await verifyOwnerEmailCode(sentCode(), link, 'wallet-account');
  expect(users.length).toBe(2);
  for (const user of users) expect(user.publicKey || user.email || user.googleSub).toBeTruthy();
});
