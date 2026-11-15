/** @jest-environment node */
import { ownerRequest } from '@/lib/auth/__tests__/testRequest';
import { GET, POST } from '@/app/api/store/published/route';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    walletSession: { findFirst: jest.fn() },
    store: { findFirst: jest.fn(), update: jest.fn() },
  },
}));

const findFirst = prisma.store.findFirst as jest.Mock;
const update = prisma.store.update as jest.Mock;

const hero = { id: 'h1', type: 'HERO', position: 0, props: { title: 'Hi' } };
const page = { id: 'p1', title: 'About', slug: 'about', components: [] };
const nav = { style: 'navbar', brand: 'B', links: [] };

const get = () => GET(ownerRequest('http://localhost/api/store/published?publicKey=GABC'));
const publish = () =>
  POST(ownerRequest('http://localhost/api/store/published', { method: 'POST', body: JSON.stringify({ publicKey: 'GABC' }) }));

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: 'GABC', expiresAt: new Date(Date.now() + 60000) });
});

describe('POST /api/store/published', () => {
  test('copies layout, theme, pages and navigation in one update', async () => {
    findFirst.mockResolvedValue({ id: 's1', layout: [hero], theme: { t: 1 }, pages: [page], navigation: nav });
    const res = await publish();
    expect(res.status).toBe(200);
    expect(update).toHaveBeenCalledTimes(1);
    const { data } = update.mock.calls[0][0];
    expect(data.publishedLayout).toEqual([hero]);
    expect(data.publishedTheme).toEqual({ t: 1 });
    expect(data.publishedPages).toEqual([page]);
    expect(data.publishedNavigation).toEqual(nav);
    expect(data.publishedAt).toBeInstanceOf(Date);
  });

  test('a malformed stored navigation publishes as DbNull instead of failing', async () => {
    findFirst.mockResolvedValue({ id: 's1', layout: [hero], theme: {}, pages: [page], navigation: 'garbage' });
    const res = await publish();
    expect(res.status).toBe(200);
    expect(update.mock.calls[0][0].data.publishedNavigation).toBe(Prisma.DbNull);
  });

  test('with an empty home layout still returns 400', async () => {
    findFirst.mockResolvedValue({ id: 's1', layout: [], theme: {}, pages: [page], navigation: nav });
    const res = await publish();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Add at least one block before publishing.');
    expect(update).not.toHaveBeenCalled();
  });
});

describe('GET /api/store/published', () => {
  test('returns pages [] and navigation null for a store published before this phase', async () => {
    findFirst.mockResolvedValue({
      publishedLayout: [hero],
      publishedTheme: {},
      publishedPages: null,
      publishedNavigation: null,
      publishedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const json = await (await get()).json();
    expect(json.layout).toEqual([hero]);
    expect(json.pages).toEqual([]);
    expect(json.navigation).toBeNull();
  });

  test('returns the snapshot, not newer draft pages', async () => {
    findFirst.mockResolvedValue({
      pages: [{ id: 'draft', title: 'Draft', slug: 'draft', components: [] }],
      navigation: { style: 'sidebar', brand: 'draft', links: [] },
      publishedLayout: [hero],
      publishedTheme: {},
      publishedPages: [page],
      publishedNavigation: nav,
      publishedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const json = await (await get()).json();
    expect(json.pages).toEqual([page]);
    expect(json.navigation).toEqual(nav);
  });

  test('never published returns empty values', async () => {
    findFirst.mockResolvedValue({ publishedLayout: null });
    expect(await (await get()).json()).toEqual({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null });
  });
});
