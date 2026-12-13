/** @jest-environment node */
import { ownerRequest } from '@/lib/auth/__tests__/testRequest';
import { Prisma } from '@prisma/client';
import { GET, POST } from '@/app/api/store/layout/route';
import { prisma } from '@/lib/db/prisma';
import { ensureFirstStore } from '@/lib/stores/create';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    walletSession: { findFirst: jest.fn() },
    store: { update: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
  },
}));
jest.mock('@/lib/stores/create', () => ({ ensureFirstStore: jest.fn() }));

const updateStore = prisma.store.update as jest.Mock;
const firstStore = ensureFirstStore as jest.Mock;
const findUnique = prisma.store.findUnique as jest.Mock;

const post = (body: unknown) =>
  POST(ownerRequest('http://localhost/api/store/layout', { method: 'POST', body: JSON.stringify(body) }));

const hero = { id: 'h1', type: 'HERO', position: 0, props: { title: 'Hi' } };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: 'OWNER', expiresAt: new Date(Date.now() + 60000) });
  mockStoreTable(prisma.store.findFirst as jest.Mock);
  firstStore.mockResolvedValue({ id: 's1' });
  updateStore.mockResolvedValue({ id: 's1' });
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
    expect(updateStore).not.toHaveBeenCalled();
    expect(firstStore).not.toHaveBeenCalled();
  });

  test('without pages or navigation leaves those columns out of the update', async () => {
    const res = await post({ publicKey: 'GABC', layout: [hero], theme: { a: 1 } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, storeId: 's1' });
    expect(firstStore).toHaveBeenCalledWith('OWNER', '');
    const args = updateStore.mock.calls[0][0];
    expect(args.where).toEqual({ id: 's1' });
    expect(Object.keys(args.data).sort()).toEqual(['layout', 'theme']);
    expect(args.data.theme).toEqual({ a: 1 });
    expect(args.data).not.toHaveProperty('pages');
    expect(args.data).not.toHaveProperty('navigation');
  });

  test('with a legacy hero payload still returns 200', async () => {
    const res = await post({
      publicKey: 'GABC',
      layout: [{ id: 'h1', type: 'HERO', position: 0, props: { title: 'Old', subtitle: 'sub', buttonLabel: 'Go', buttonLink: '#shop' } }],
      theme: {},
    });
    expect(res.status).toBe(200);
    expect(updateStore.mock.calls[0][0].data.layout[0].props.buttonLink).toBeNull();
  });

  test('stores pages and navigation, and DbNull for a null navigation', async () => {
    await post({ publicKey: 'GABC', layout: [hero], theme: {}, pages: [], navigation: null });
    const { data } = updateStore.mock.calls[0][0];
    expect(data.pages).toEqual([]);
    expect(data.navigation).toBe(Prisma.DbNull);
  });
});

describe('POST /api/store/layout with a storeId', () => {
  test('saves to the given owned store without creating one', async () => {
    updateStore.mockResolvedValue({ id: 's2' });
    const res = await post({ storeId: 's2', layout: [hero], theme: {} });
    expect(await res.json()).toEqual({ success: true, storeId: 's2' });
    expect(updateStore.mock.calls[0][0].where).toEqual({ id: 's2' });
    expect(firstStore).not.toHaveBeenCalled();
  });

  test("another wallet's storeId is 404 Store not found. and nothing is written", async () => {
    const res = await post({ storeId: 's-foreign', layout: [hero], theme: {} });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
    expect(updateStore).not.toHaveBeenCalled();
    expect(firstStore).not.toHaveBeenCalled();
  });
});

describe('GET /api/store/layout', () => {
  test("reads the given owned store, or the wallet's first store without a storeId", async () => {
    findUnique.mockResolvedValue({ layout: [hero], theme: {}, pages: [], navigation: null });
    await GET(ownerRequest('http://localhost/api/store/layout?storeId=s2'));
    expect(findUnique).toHaveBeenLastCalledWith({ where: { id: 's2' } });
    await GET(ownerRequest('http://localhost/api/store/layout?publicKey=FOREIGN'));
    expect(findUnique).toHaveBeenLastCalledWith({ where: { id: 's1' } });
  });

  test("another wallet's storeId is 404 Store not found.", async () => {
    const res = await GET(ownerRequest('http://localhost/api/store/layout?storeId=s-foreign'));
    expect(res.status).toBe(404);
    expect(findUnique).not.toHaveBeenCalled();
  });

  test('returns normalized pages and navigation', async () => {
    findUnique.mockResolvedValue({ layout: [hero], theme: {}, pages: null, navigation: null });
    const res = await GET(ownerRequest('http://localhost/api/store/layout?storeId=s1'));
    const json = await res.json();
    expect(json.pages).toEqual([]);
    expect(json.navigation).toBeNull();
  });
});
