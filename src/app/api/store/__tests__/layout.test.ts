/** @jest-environment node */
import { ownerRequest } from '@/lib/auth/__tests__/testRequest';
import { Prisma } from '@prisma/client';
import { GET, POST } from '@/app/api/store/layout/route';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    walletSession: { findFirst: jest.fn() },
    user: { upsert: jest.fn() },
    store: { upsert: jest.fn(), findFirst: jest.fn() },
  },
}));

const upsertStore = prisma.store.upsert as jest.Mock;
const upsertUser = prisma.user.upsert as jest.Mock;
const findFirst = prisma.store.findFirst as jest.Mock;

const post = (body: unknown) =>
  POST(ownerRequest('http://localhost/api/store/layout', { method: 'POST', body: JSON.stringify(body) }));

const hero = { id: 'h1', type: 'HERO', position: 0, props: { title: 'Hi' } };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: 'GABC', expiresAt: new Date(Date.now() + 60000) });
  upsertUser.mockResolvedValue({ id: 'u1' });
  upsertStore.mockResolvedValue({ id: 's1' });
});

describe('POST /api/store/layout', () => {
  test('rejects a javascript: nav link with 400 and writes nothing', async () => {
    const res = await post({
      publicKey: 'GABC',
      layout: [hero],
      theme: {},
      navigation: {
        style: 'navbar',
        brand: '',
        links: [{ id: 'l1', label: 'x', target: { kind: 'url', href: 'javascript:alert(1)' } }],
      },
    });
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).error).toBe('string');
    expect(upsertStore).not.toHaveBeenCalled();
    expect(upsertUser).not.toHaveBeenCalled();
  });

  test('without pages or navigation leaves those columns out of the update', async () => {
    const res = await post({ publicKey: 'GABC', layout: [hero], theme: { a: 1 } });
    expect(res.status).toBe(200);
    const args = upsertStore.mock.calls[0][0];
    expect(args.update).not.toHaveProperty('pages');
    expect(args.update).not.toHaveProperty('navigation');
    expect(args.create).not.toHaveProperty('pages');
    expect(args.create).not.toHaveProperty('navigation');
  });

  test('with a legacy hero payload still returns 200', async () => {
    const res = await post({
      publicKey: 'GABC',
      layout: [{ id: 'h1', type: 'HERO', position: 0, props: { title: 'Old', subtitle: 'sub', buttonLabel: 'Go', buttonLink: '#shop' } }],
      theme: {},
    });
    expect(res.status).toBe(200);
    expect(upsertStore.mock.calls[0][0].update.layout[0].props.buttonLink).toBeNull();
  });

  test('stores pages and navigation, and DbNull for a null navigation', async () => {
    await post({ publicKey: 'GABC', layout: [hero], theme: {}, pages: [], navigation: null });
    const { update } = upsertStore.mock.calls[0][0];
    expect(update.pages).toEqual([]);
    expect(update.navigation).toBe(Prisma.DbNull);
  });
});

describe('GET /api/store/layout', () => {
  test('returns empty values for an unknown store', async () => {
    findFirst.mockResolvedValue(null);
    const res = await GET(ownerRequest('http://localhost/api/store/layout?publicKey=GABC'));
    expect(await res.json()).toEqual({ layout: [], theme: {}, pages: [], navigation: null });
  });

  test('returns normalized pages and navigation', async () => {
    findFirst.mockResolvedValue({ layout: [hero], theme: {}, pages: null, navigation: null });
    const res = await GET(ownerRequest('http://localhost/api/store/layout?publicKey=GABC'));
    const json = await res.json();
    expect(json.pages).toEqual([]);
    expect(json.navigation).toBeNull();
  });
});
