/** @jest-environment node */
import { ownerRequest } from '@/lib/auth/__tests__/testRequest';
import { GET, POST } from '@/app/api/store/newsletter/route';
import { prisma } from '@/lib/db/prisma';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    walletSession: { findFirst: jest.fn() },
    user: { upsert: jest.fn(), create: jest.fn() },
    store: { findFirst: jest.fn(), findUnique: jest.fn(), upsert: jest.fn(), create: jest.fn() },
    newsletterSubscription: { upsert: jest.fn(), create: jest.fn(), count: jest.fn() },
  },
}));

const userUpsert = prisma.user.upsert as jest.Mock;
const userCreate = prisma.user.create as jest.Mock;
const findFirst = prisma.store.findFirst as jest.Mock;
const storeUpsert = prisma.store.upsert as jest.Mock;
const storeCreate = prisma.store.create as jest.Mock;
const subUpsert = prisma.newsletterSubscription.upsert as jest.Mock;
const subCreate = prisma.newsletterSubscription.create as jest.Mock;
const subCount = prisma.newsletterSubscription.count as jest.Mock;

const URL_BASE = 'http://localhost/api/store/newsletter';
// Wallet-format keys: the legacy `publicKey` body field names the wallet's first store.
const GABC = `GABC${'A'.repeat(52)}`;
const GXYZ = `GXYZ${'A'.repeat(52)}`;
const GUNKNOWN = `GUNKNOWN${'A'.repeat(48)}`;
const ref = { handle: 'shop', name: null, createdAt: new Date(0), user: { publicKey: 'G' } };
const publishedStore = { id: 's1', ...ref, publishedLayout: [{ id: 'h1', type: 'HERO', position: 0, props: {} }] };

const post = (body: string) => POST(ownerRequest(URL_BASE, { method: 'POST', body }));
const subscribe = (payload: unknown) => post(JSON.stringify(payload));

// A tiny in-memory stand-in for the (storeId, email) unique pair.
function useFakeTable() {
  const rows = new Map<string, { storeId: string; email: string }>();
  subUpsert.mockImplementation(
    async ({ where, create }: { where: { storeId_email: { storeId: string; email: string } }; create: { storeId: string; email: string } }) => {
      const key = `${where.storeId_email.storeId}|${where.storeId_email.email}`;
      if (!rows.has(key)) rows.set(key, { storeId: create.storeId, email: create.email });
      return rows.get(key);
    },
  );
  return rows;
}

function expectNoWrites() {
  expect(userUpsert).not.toHaveBeenCalled();
  expect(userCreate).not.toHaveBeenCalled();
  expect(storeUpsert).not.toHaveBeenCalled();
  expect(storeCreate).not.toHaveBeenCalled();
  expect(subUpsert).not.toHaveBeenCalled();
  expect(subCreate).not.toHaveBeenCalled();
}

function expectNoDatabase() {
  expectNoWrites();
  expect(findFirst).not.toHaveBeenCalled();
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: GABC, expiresAt: new Date(Date.now() + 60000) });
  // The route resolves the store (findFirst for a wallet), then reads it by id: the row findFirst last gave.
  (prisma.store.findUnique as jest.Mock).mockImplementation(async ({ where }: { where: { id?: string } }) => {
    const last = await findFirst.mock.results.at(-1)?.value;
    return last && last.id === where.id ? last : null;
  });
});

describe('POST /api/store/newsletter', () => {
  test('201 and one stored row for a published store', async () => {
    findFirst.mockResolvedValue(publishedStore);
    const rows = useFakeTable();
    const res = await subscribe({ publicKey: GABC, email: 'shopper@example.com' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true });
    expect(subUpsert).toHaveBeenCalledWith({
      where: { storeId_email: { storeId: 's1', email: 'shopper@example.com' } },
      update: {},
      create: { storeId: 's1', email: 'shopper@example.com' },
    });
    expect(Array.from(rows.values())).toEqual([{ storeId: 's1', email: 'shopper@example.com' }]);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { user: { publicKey: GABC } } }));
    expect(userUpsert).not.toHaveBeenCalled();
    expect(storeUpsert).not.toHaveBeenCalled();
  });

  test('a repeat in different case and spacing returns 201 and creates no second row', async () => {
    findFirst.mockResolvedValue(publishedStore);
    const rows = useFakeTable();
    const first = await subscribe({ publicKey: GABC, email: 'shopper@example.com' });
    const second = await subscribe({ publicKey: GABC, email: '  Shopper@EXAMPLE.com \n' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await first.json()).toEqual(await second.json());
    expect(rows.size).toBe(1);
    expect(subUpsert.mock.calls[1][0].where.storeId_email.email).toBe('shopper@example.com');
    expect(subCreate).not.toHaveBeenCalled();
  });

  test('the same email on two stores stores two rows', async () => {
    const rows = useFakeTable();
    findFirst.mockResolvedValueOnce(publishedStore).mockResolvedValueOnce({ ...publishedStore, id: 's2' });
    expect((await subscribe({ publicKey: GABC, email: 'a@b.co' })).status).toBe(201);
    expect((await subscribe({ publicKey: GXYZ, email: 'a@b.co' })).status).toBe(201);
    expect(rows.size).toBe(2);
  });

  test('unknown key returns 404 and never calls user or store upsert/create', async () => {
    findFirst.mockResolvedValue(null);
    const res = await subscribe({ publicKey: GUNKNOWN, email: 'a@b.co' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Sign-ups are not available' });
    expectNoWrites();
  });

  test('unpublished store returns the identical 404 body', async () => {
    findFirst.mockResolvedValue(null);
    const unknown = await subscribe({ publicKey: GUNKNOWN, email: 'a@b.co' });
    findFirst.mockResolvedValue({ id: 's1', ...ref, publishedLayout: null });
    const unpublished = await subscribe({ publicKey: GABC, email: 'a@b.co' });
    expect(unpublished.status).toBe(404);
    expect(unpublished.status).toBe(unknown.status);
    expect(await unpublished.text()).toBe(await unknown.text());
    expectNoWrites();
  });

  test('body over 2048 bytes returns 413 and touches nothing', async () => {
    // Multi-byte characters: under 2048 characters, over 2048 bytes.
    const email = `${'é'.repeat(1100)}@b.co`;
    const body = JSON.stringify({ publicKey: GABC, email });
    expect(body.length).toBeLessThan(2048);
    const res = await post(body);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'Request too large' });
    expectNoDatabase();
  });

  test('a body of exactly 2048 bytes is not rejected as too large', async () => {
    findFirst.mockResolvedValue(publishedStore);
    useFakeTable();
    const base = JSON.stringify({ publicKey: GABC, email: 'a@b.co', pad: '' });
    const body = JSON.stringify({ publicKey: GABC, email: 'a@b.co', pad: 'x'.repeat(2048 - base.length) });
    expect(Buffer.byteLength(body)).toBe(2048);
    expect((await post(body)).status).toBe(201);
  });

  test('malformed JSON returns 400', async () => {
    for (const body of ['{not json', '', '{"publicKey":"GABC",']) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid request' });
    }
    expectNoDatabase();
  });

  test('a body that is not a JSON object returns 400, not 500', async () => {
    for (const body of ['null', '[]', '["a@b.co"]', '"a@b.co"', '42', 'true']) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid request' });
    }
    expectNoDatabase();
  });

  test('missing, non-string, malformed, and over-254-character emails return 400 and touch nothing', async () => {
    const longEmail = `${'a'.repeat(250)}@b.co`;
    expect(longEmail.length).toBeGreaterThan(254);
    const bad: unknown[] = [undefined, null, 42, ['a@b.co'], { e: 'a@b.co' }, '', '   ', 'not-an-email', 'a@b', 'a b@c.co', longEmail];
    for (const email of bad) {
      const res = await subscribe({ publicKey: GABC, email });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'A valid email is required' });
    }
    expectNoDatabase();
  });

  test('an email of exactly 254 characters after trimming is accepted', async () => {
    findFirst.mockResolvedValue(publishedStore);
    useFakeTable();
    const email = `${'a'.repeat(249)}@b.co`;
    expect(email.length).toBe(254);
    expect((await subscribe({ publicKey: GABC, email: `  ${email}  ` })).status).toBe(201);
  });

  test('a missing publicKey returns 400', async () => {
    for (const publicKey of [undefined, null, '', 42, ['GABC'], 'G'.repeat(129)]) {
      const res = await subscribe({ publicKey, email: 'a@b.co' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Store required' });
    }
    expectNoDatabase();
  });

  test('a publicKey with a NUL or control character returns 400 and touches nothing', async () => {
    for (const publicKey of ['GA\u0000BC', 'GABC\u001f', '\u007fGABC', 'GA\nBC']) {
      const res = await subscribe({ publicKey, email: 'a@b.co' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Store required' });
    }
    expectNoDatabase();
  });

  test('an email with a NUL or control character returns 400 and touches nothing', async () => {
    for (const email of ['a\u0000b@c.co', 'a@b.co\u007f', '\u0001a@b.co', 'a@b\u001f.co']) {
      const res = await subscribe({ publicKey: GABC, email });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'A valid email is required' });
    }
    expectNoDatabase();
  });

  test('a database failure returns 500 without leaking the message', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    findFirst.mockResolvedValue(publishedStore);
    subUpsert.mockRejectedValue(new Error('connection to db:5432 refused SECRET'));
    const res = await subscribe({ publicKey: GABC, email: 'a@b.co' });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'Internal Server Error' });
    expect(text).not.toContain('SECRET');
    spy.mockRestore();
  });
});

describe('GET /api/store/newsletter', () => {
  beforeEach(() => {
    (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: 'OWNER', expiresAt: new Date(Date.now() + 60000) });
    mockStoreTable(findFirst);
  });

  test("returns the count for the given owned store, or the wallet's first store without a storeId", async () => {
    subCount.mockResolvedValue(3);
    const res = await GET(ownerRequest(`${URL_BASE}?storeId=s2`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 3 });
    expect(subCount).toHaveBeenCalledWith({ where: { storeId: 's2' } });
    await GET(ownerRequest(`${URL_BASE}?publicKey=FOREIGN`));
    expect(subCount).toHaveBeenLastCalledWith({ where: { storeId: 's1' } });
    expectNoWrites();
  });

  test("another wallet's or an unknown storeId is 404 Store not found. without counting", async () => {
    for (const storeId of ['s-foreign', 'missing', 'G'.repeat(129), 'GA\u0000BC']) {
      const res = await GET(ownerRequest(`${URL_BASE}?storeId=${encodeURIComponent(storeId)}`));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Store not found.' });
    }
    expect(subCount).not.toHaveBeenCalled();
  });

  test('a wallet with no store counts 0 without a storeId, and gets 404 for an explicit one', async () => {
    (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: GUNKNOWN });
    const res = await GET(ownerRequest(URL_BASE));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 0 });
    expect(subCount).not.toHaveBeenCalled();
    expect((await GET(ownerRequest(`${URL_BASE}?storeId=s1`))).status).toBe(404);
    expectNoWrites();
  });

  test('a database failure returns 500 without leaking the message', async () => {
    findFirst.mockRejectedValue(new Error('SECRET'));
    const res = await GET(ownerRequest(`${URL_BASE}?storeId=s1`));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('SECRET');
  });
});
