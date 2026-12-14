/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { GET as published } from '@/app/api/store/published/route';
import { GET as products } from '@/app/api/store/products/route';
import { POST as contact } from '@/app/api/store/contact/route';
import { POST as subscribe } from '@/app/api/store/newsletter/route';
import { PUBLISHED_STOREFRONT_HEADER, STORE_UNAVAILABLE_HEADER } from '@/pwa/storefront';
import { loadStoreBilling } from '@/lib/billing/status';

// One wallet with two published stores (cedar first, pine second) and an old handle of pine.
const WALLET = `G${'C'.repeat(55)}`;
const hero = (title: string) => [{ id: 'h1', type: 'HERO', position: 0, props: { title } }];
const STORES = [
  { id: 's-cedar', handle: 'cedar', createdAt: new Date('2026-01-01'), publishedLayout: hero('Cedar') },
  { id: 's-pine', handle: 'pine', createdAt: new Date('2026-02-01'), publishedLayout: hero('Pine') },
  { id: 's-draft', handle: 'draft-only', createdAt: new Date('2026-03-01'), publishedLayout: null },
];
const full = (s: (typeof STORES)[number]) => ({
  ...s, name: null, user: { publicKey: WALLET }, publishedTheme: {}, publishedPages: [], publishedNavigation: null,
  publishedAt: s.publishedLayout ? new Date('2026-04-01') : null,
});

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  walletSession: { findFirst: jest.fn() },
  store: { findFirst: jest.fn(), findUnique: jest.fn() },
  storeHandleRedirect: { findUnique: jest.fn() },
  product: { findMany: jest.fn() },
  contactSubmission: { create: jest.fn() },
  newsletterSubscription: { upsert: jest.fn() },
  platformBillingPolicy: { findFirst: jest.fn() },
} }));
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));
const load = loadStoreBilling as jest.Mock;

const db = jest.mocked(prisma, { shallow: false });

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost';
  (db.store.findUnique as jest.Mock).mockImplementation(async ({ where }: { where: { id?: string; handle?: string } }) => {
    const s = STORES.find((x) => (where.id !== undefined ? x.id === where.id : x.handle === where.handle));
    return s ? full(s) : null;
  });
  (db.store.findFirst as jest.Mock).mockImplementation(async ({ where }: { where: { user?: { publicKey?: string } } }) =>
    (where.user?.publicKey === WALLET ? full(STORES[0]) : null));
  (db.storeHandleRedirect.findUnique as jest.Mock).mockImplementation(async ({ where }: { where: { handle: string } }) =>
    (where.handle === 'old-pine' ? { handle: 'old-pine', store: full(STORES[1]) } : null));
  (db.platformBillingPolicy.findFirst as jest.Mock).mockResolvedValue(null);
  delete process.env.E2E_CLOCK;
  (db.product.findMany as jest.Mock).mockImplementation(async ({ where }: { where: { storeId: string } }) => [
    { id: `p-${where.storeId}`, storeId: where.storeId, name: 'Mug', priceAmount: '1', assetCode: 'XLM', createdAt: new Date(), updatedAt: new Date() },
  ]);
});

const get = (path: string) => new Request(`http://localhost/api/store/${path}`);
const post = (path: string, body: unknown) => new Request(`http://localhost/api/store/${path}`, {
  method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const title = async (res: Response) => (await res.json()).layout[0]?.props.title;

describe('GET /api/store/published (public)', () => {
  test('store=<handle> serves that store, a second store of the same wallet included', async () => {
    const res = await published(get('published?store=pine'));
    expect(res.status).toBe(200);
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBe('1');
    expect(await title(res)).toBe('Pine');
  });

  test('an old handle serves the renamed store', async () => {
    expect(await title(await published(get('published?store=old-pine')))).toBe('Pine');
  });

  test('the legacy publicKey=<wallet> still serves the first store', async () => {
    expect(await title(await published(get(`published?publicKey=${WALLET}`)))).toBe('Cedar');
  });

  test('store=<wallet> (old shopper clients) is the first store; publicKey=<handle> is that handle', async () => {
    expect(await title(await published(get(`published?store=${WALLET}`)))).toBe('Cedar');
    expect(await title(await published(get('published?publicKey=pine&offline=1')))).toBe('Pine');
  });

  test('an unknown store reads as never published; no parameter is 400', async () => {
    expect(await (await published(get('published?store=nobody'))).json()).toEqual({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null, available: true });
    expect((await published(get('published'))).status).toBe(400);
  });
});

describe('GET /api/store/products (public)', () => {
  test('store=<handle> lists that store\'s products', async () => {
    const res = await products(get('products?store=pine'));
    expect((await res.json()).products.map((p: { id: string }) => p.id)).toEqual(['p-s-pine']);
    expect(db.product.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId: 's-pine' } }));
  });

  test('legacy publicKey=<wallet> lists the first store\'s', async () => {
    const res = await products(get(`products?publicKey=${WALLET}`));
    expect((await res.json()).products.map((p: { id: string }) => p.id)).toEqual(['p-s-cedar']);
  });

  test('an unknown store lists nothing; no parameter is 400', async () => {
    expect((await (await products(get('products?store=nobody'))).json()).products).toEqual([]);
    expect((await products(get('products'))).status).toBe(400);
  });
});

describe('storefront data and store availability', () => {
  const requiredWith = (status: string) => {
    (db.platformBillingPolicy.findFirst as jest.Mock).mockResolvedValue({ mode: 'REQUIRED' });
    load.mockResolvedValue({ status, until: null, facts: {} });
  };

  test('outside REQUIRED the snapshot is served as today, marked available, after one policy read', async () => {
    const res = await published(get('published?store=pine&offline=1'));
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBe('1');
    expect(res.headers.get(STORE_UNAVAILABLE_HEADER)).toBeNull();
    expect((await res.json()).available).toBe(true);
    expect(db.platformBillingPolicy.findFirst).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  test('a GRACE store under REQUIRED is served and available', async () => {
    requiredWith('GRACE');
    const res = await published(get('published?store=pine&offline=1'));
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBe('1');
    expect(await title(res)).toBe('Pine');
    expect(load).toHaveBeenCalledWith('s-pine', expect.any(Date), prisma);
  });

  test('an UNAVAILABLE store serves no snapshot, is marked unavailable, and is never saved or cached', async () => {
    requiredWith('UNAVAILABLE');
    const res = await published(get('published?store=pine&offline=1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null, available: false });
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBeNull();
    expect(res.headers.get(STORE_UNAVAILABLE_HEADER)).toBe('1');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });

  test('an UNAVAILABLE store lists no products, with one billing read however many products it has', async () => {
    requiredWith('UNAVAILABLE');
    const res = await products(get('products?store=pine&offline=1'));
    expect(await res.json()).toEqual({ products: [], available: false });
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBeNull();
    expect(res.headers.get(STORE_UNAVAILABLE_HEADER)).toBe('1');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(db.product.findMany).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('products of an available store: one policy read, the same answer as today', async () => {
    const res = await products(get('products?store=pine&offline=1'));
    const json = await res.json();
    expect(Object.keys(json)).toEqual(['products']);
    expect(res.headers.get(PUBLISHED_STOREFRONT_HEADER)).toBe('1');
    expect(db.platformBillingPolicy.findFirst).toHaveBeenCalledTimes(1);
  });

  test('the availability check follows the E2E test clock', async () => {
    process.env.E2E_CLOCK = '1';
    requiredWith('GRACE');
    await published(new Request('http://localhost/api/store/published?store=pine', { headers: { 'x-sorocart-test-now': '2031-05-01T00:00:00.000Z' } }));
    expect(db.platformBillingPolicy.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { canceledAt: null, effectiveAt: { lte: new Date('2031-05-01T00:00:00.000Z') } } }));
  });
});

describe('POST /api/store/contact and /api/store/newsletter (public)', () => {
  const message = { name: 'Ann', email: 'ann@example.com', message: 'Hi' };

  test('store=<handle> files the message and sign-up under that store', async () => {
    expect((await contact(post('contact', { store: 'pine', ...message }))).status).toBe(201);
    expect(db.contactSubmission.create).toHaveBeenCalledWith({ data: expect.objectContaining({ storeId: 's-pine' }) });
    expect((await subscribe(post('newsletter', { store: 'pine', email: 'ann@example.com' }))).status).toBe(201);
    expect(db.newsletterSubscription.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { storeId: 's-pine', email: 'ann@example.com' } }));
  });

  test('the legacy publicKey=<wallet> body is the first store', async () => {
    expect((await contact(post('contact', { publicKey: WALLET, ...message }))).status).toBe(201);
    expect(db.contactSubmission.create).toHaveBeenCalledWith({ data: expect.objectContaining({ storeId: 's-cedar' }) });
    expect((await subscribe(post('newsletter', { publicKey: WALLET, email: 'ann@example.com' }))).status).toBe(201);
    expect(db.newsletterSubscription.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { storeId: 's-cedar', email: 'ann@example.com' } }));
  });

  test('an unknown or unpublished store is the same 404; a missing store is 400', async () => {
    for (const store of ['nobody', 'draft-only']) {
      expect((await contact(post('contact', { store, ...message }))).status).toBe(404);
      expect((await subscribe(post('newsletter', { store, email: 'ann@example.com' }))).status).toBe(404);
    }
    expect((await contact(post('contact', message))).status).toBe(400);
    expect((await subscribe(post('newsletter', { email: 'ann@example.com' }))).status).toBe(400);
    expect(db.contactSubmission.create).not.toHaveBeenCalled();
    expect(db.newsletterSubscription.upsert).not.toHaveBeenCalled();
  });
});
