/** @jest-environment node */
import { mockOwner, ownerRequest } from '@/lib/auth/__tests__/testRequest';
import { GET, POST } from '@/app/api/store/published/route';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';
import { loadStoreBilling, type BillingStatus } from '@/lib/billing/status';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    ownerSession: { findFirst: jest.fn() },
    store: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    platformBillingPolicy: { findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  },
}));
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));

const findFirst = prisma.store.findFirst as jest.Mock;
const update = prisma.store.update as jest.Mock;
const findUnique = prisma.store.findUnique as jest.Mock;
const findPolicy = prisma.platformBillingPolicy.findFirst as jest.Mock;
const load = loadStoreBilling as jest.Mock;

const billing = (status: BillingStatus) => ({ status, until: null, plan: null });

const hero = { id: 'h1', type: 'HERO', position: 0, props: { title: 'Hi' } };
const page = { id: 'p1', title: 'About', slug: 'about', components: [] };
const nav = { style: 'navbar', brand: 'B', links: [] };

const WALLET = `G${'A'.repeat(55)}`;
const get = () => GET(ownerRequest(`http://localhost/api/store/published?publicKey=${WALLET}`));
const publish = (storeId: unknown = 's1') =>
  POST(ownerRequest('http://localhost/api/store/published', { method: 'POST', body: JSON.stringify({ storeId, publicKey: 'FOREIGN' }) }));

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  findPolicy.mockResolvedValue(null);
  load.mockResolvedValue(billing('NOT_REQUIRED'));
  delete process.env.E2E_CLOCK;
  mockOwner(prisma, { userId: 'GABC' });
});

describe('POST /api/store/published', () => {
  beforeEach(() => {
    mockOwner(prisma, { userId: 'OWNER' });
    mockStoreTable(findFirst);
  });

  test('copies layout, theme, pages and navigation in one update', async () => {
    findUnique.mockResolvedValue({ id: 's2', layout: [hero], theme: { t: 1 }, pages: [page], navigation: nav });
    const res = await publish('s2');
    expect(res.status).toBe(200);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 's2' } });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].where).toEqual({ id: 's2' });
    const { data } = update.mock.calls[0][0];
    expect(data.publishedLayout).toEqual([hero]);
    expect(data.publishedTheme).toEqual({ t: 1 });
    expect(data.publishedPages).toEqual([page]);
    expect(data.publishedNavigation).toEqual(nav);
    expect(data.publishedAt).toBeInstanceOf(Date);
  });

  test('a malformed stored navigation publishes as DbNull instead of failing', async () => {
    findUnique.mockResolvedValue({ id: 's1', layout: [hero], theme: {}, pages: [page], navigation: 'garbage' });
    const res = await publish();
    expect(res.status).toBe(200);
    expect(update.mock.calls[0][0].data.publishedNavigation).toBe(Prisma.DbNull);
  });

  test('with an empty home layout still returns 400', async () => {
    findUnique.mockResolvedValue({ id: 's1', layout: [], theme: {}, pages: [page], navigation: nav });
    const res = await publish();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Add at least one block before publishing.');
    expect(update).not.toHaveBeenCalled();
  });

  test('an email-only owner gets 409 wallet_required and nothing is published', async () => {
    mockOwner(prisma, { userId: 'OWNER', wallet: null, email: 'owner@example.com', method: 'EMAIL' });
    findUnique.mockResolvedValue({ id: 's1', layout: [hero], theme: {}, pages: [page], navigation: nav });
    const res = await publish('s1');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Connect a wallet to publish.', code: 'wallet_required' });
    expect(update).not.toHaveBeenCalled();
  });

  test('a Google-signed-in owner whose account has a wallet publishes', async () => {
    mockOwner(prisma, { userId: 'OWNER', wallet: 'GWALLET', email: 'owner@example.com', method: 'GOOGLE' });
    findUnique.mockResolvedValue({ id: 's1', layout: [hero], theme: {}, pages: [page], navigation: nav });
    expect((await publish('s1')).status).toBe(200);
    expect(update).toHaveBeenCalledTimes(1);
  });

  test("another account's storeId is 404 Store not found. and publishes nothing", async () => {
    const res = await publish('s-foreign');
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
    expect(findUnique).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('POST /api/store/published: billing', () => {
  const draft = { id: 's1', layout: [hero], theme: {}, pages: [page], navigation: nav };
  beforeEach(() => {
    mockOwner(prisma, { userId: 'OWNER' });
    mockStoreTable(findFirst);
    findUnique.mockResolvedValue(draft);
  });

  test.each<[BillingStatus, string]>([
    ['UNAVAILABLE', 'Your plan is unpaid. Pay for it, or move to Free, to publish.'],
    ['SUSPENDED', 'Your account is suspended, so you cannot publish.'],
  ])('an account that is %s is 402 with its status and publishes nothing', async (status, error) => {
    load.mockResolvedValue(billing(status));
    const res = await publish();
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error, billing: { status } });
    expect(update).not.toHaveBeenCalled();
  });

  test.each<BillingStatus>(['NOT_REQUIRED', 'FREE', 'TRIAL', 'ACTIVE', 'GRACE'])('a %s store publishes', async (status) => {
    load.mockResolvedValue(billing(status));
    expect((await publish()).status).toBe(200);
    expect(update).toHaveBeenCalledTimes(1);
  });

  test('billing is read and the store written in one transaction, at the same now', async () => {
    const res = await publish();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('s1', expect.any(Date), prisma);
    const { publishedAt } = await res.json();
    expect(load.mock.calls[0][1].toISOString()).toBe(publishedAt);
  });

  test('under E2E_CLOCK the publish uses the test clock', async () => {
    process.env.E2E_CLOCK = '1';
    const res = await POST(ownerRequest('http://localhost/api/store/published', {
      method: 'POST', body: JSON.stringify({ storeId: 's1' }), headers: { 'x-sorocart-test-now': '2031-05-01T00:00:00.000Z' },
    }));
    expect((await res.json()).publishedAt).toBe('2031-05-01T00:00:00.000Z');
  });
});

describe('GET /api/store/published', () => {
  // The legacy publicKey= names the wallet's first store; the snapshot is then read by id.
  beforeEach(() => {
    findFirst.mockResolvedValue({ id: 's1', handle: 'shop', name: null, createdAt: new Date(0), user: { publicKey: WALLET } });
  });

  test('returns pages [] and navigation null for a store published before this phase', async () => {
    findUnique.mockResolvedValue({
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
    findUnique.mockResolvedValue({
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
    findUnique.mockResolvedValue({ publishedLayout: null });
    expect(await (await get()).json()).toEqual({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null, available: true });
  });
});
