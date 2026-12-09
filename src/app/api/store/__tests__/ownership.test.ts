/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { GET as draft, POST as save } from '@/app/api/store/layout/route';
import { GET as published, POST as publish } from '@/app/api/store/published/route';
import { GET as products, POST as add } from '@/app/api/store/products/route';
import { PATCH, DELETE } from '@/app/api/store/products/[id]/route';
import { GET as contacts, POST as contact } from '@/app/api/store/contact/route';
import { GET as subscriptions, POST as subscribe } from '@/app/api/store/newsletter/route';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  walletSession: { findFirst: jest.fn() }, user: { upsert: jest.fn() },
  store: { findFirst: jest.fn(), upsert: jest.fn(), update: jest.fn() },
  product: { create: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn() },
  contactSubmission: { create: jest.fn(), count: jest.fn() },
  newsletterSubscription: { upsert: jest.fn(), count: jest.fn() }, $transaction: jest.fn(),
} }));
const token = 'a'.repeat(64);
const request = (path: string, method = 'GET', body?: unknown, cookie = true, origin = 'http://localhost') => new Request(`http://localhost/api/store/${path}`, {
  method, headers: { Origin: origin, ...(cookie ? { Cookie: `sorocart-session=${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const noWrites = () => {
  for (const fn of [prisma.user.upsert, prisma.store.upsert, prisma.store.update, prisma.product.create, prisma.product.updateMany, prisma.product.deleteMany, prisma.contactSubmission.create, prisma.newsletterSubscription.upsert]) expect(fn).not.toHaveBeenCalled();
};
beforeEach(() => {
  jest.resetAllMocks(); process.env.NEXTAUTH_URL = 'http://localhost';
  (prisma.walletSession.findFirst as jest.Mock).mockResolvedValue({ publicKey: 'OWNER' });
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
});

test('all owner-only surfaces reject an anonymous request without writing data', async () => {
  const cases = [
    () => draft(request('layout?publicKey=OWNER', 'GET', undefined, false)),
    () => save(request('layout', 'POST', { publicKey: 'OWNER', layout: [], theme: {} }, false)),
    () => publish(request('published', 'POST', { publicKey: 'OWNER' }, false)),
    () => add(request('products', 'POST', { publicKey: 'OWNER', name: 'X', priceAmount: 1 }, false)),
    () => PATCH(request('products/id', 'PATCH', { name: 'X' }, false), { params: Promise.resolve({ id: 'id' }) }),
    () => DELETE(request('products/id', 'DELETE', undefined, false), { params: Promise.resolve({ id: 'id' }) }),
    () => contacts(request('contact?publicKey=OWNER', 'GET', undefined, false)),
    () => subscriptions(request('newsletter?publicKey=OWNER', 'GET', undefined, false)),
  ];
  for (const call of cases) { const response = await call(); expect(response.status).toBe(401); expect(response.headers.get('cache-control')).toContain('no-store'); }
  noWrites(); expect(prisma.store.findFirst).not.toHaveBeenCalled();
});

test('foreign store targets are forbidden and cannot leak drafts/counts or create stores', async () => {
  for (const response of [
    await draft(request('layout?publicKey=FOREIGN')),
    await save(request('layout', 'POST', { publicKey: 'FOREIGN', layout: [], theme: {} })),
    await publish(request('published', 'POST', { publicKey: 'FOREIGN' })),
    await add(request('products', 'POST', { publicKey: 'FOREIGN', name: 'X', priceAmount: 1 })),
    await contacts(request('contact?publicKey=FOREIGN')),
    await subscriptions(request('newsletter?publicKey=FOREIGN')),
  ]) expect(response.status).toBe(403);
  noWrites(); expect(prisma.store.findFirst).not.toHaveBeenCalled();
});

test('missing or foreign product ids use ownership-constrained mutation and the same 404', async () => {
  (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  (prisma.product.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
  for (const id of ['missing', 'foreign']) {
    expect((await PATCH(request(`products/${id}`, 'PATCH', { name: 'Changed' }), { params: Promise.resolve({ id }) })).status).toBe(404);
    expect((await DELETE(request(`products/${id}`, 'DELETE'), { params: Promise.resolve({ id }) })).status).toBe(404);
  }
  expect(prisma.product.updateMany).toHaveBeenCalledWith({ where: { id: 'foreign', store: { user: { publicKey: 'OWNER' } } }, data: { name: 'Changed' } });
  expect(prisma.product.findFirst).not.toHaveBeenCalled();
});

test('cross-origin writes are rejected even with a valid session', async () => {
  expect((await publish(request('published', 'POST', { publicKey: 'OWNER' }, true, 'https://evil.example'))).status).toBe(403);
  expect((await contact(request('contact', 'POST', {}, true, 'https://evil.example'))).status).toBe(403);
  expect((await subscribe(request('newsletter', 'POST', {}, true, 'https://evil.example'))).status).toBe(403);
  noWrites();
});

test('public catalog and published snapshot remain readable without a session', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await published(request('published?publicKey=OWNER', 'GET', undefined, false))).status).toBe(200);
  expect((await products(request('products?publicKey=OWNER', 'GET', undefined, false))).status).toBe(200);
  expect(prisma.walletSession.findFirst).not.toHaveBeenCalled();
});

test('anonymous contact submissions require a published store, never create stores and retain neutral failure', async () => {
  const body = { publicKey: 'OWNER', name: 'Shopper', email: 'a@b.co', message: 'Hello' };
  for (const store of [null, { id: 's1', publishedLayout: null }]) {
    (prisma.store.findFirst as jest.Mock).mockResolvedValue(store);
    expect((await contact(request('contact', 'POST', body, false))).status).toBe(404);
  }
  noWrites();
  (prisma.store.findFirst as jest.Mock).mockResolvedValue({ id: 's1', publishedLayout: [] });
  expect((await contact(request('contact', 'POST', body, false))).status).toBe(201);
  expect(prisma.user.upsert).not.toHaveBeenCalled(); expect(prisma.store.upsert).not.toHaveBeenCalled();
});

test('malformed protected bodies fail without leaking exceptions', async () => {
  const malformed = new Request('http://localhost/api/store/layout', { method: 'POST', headers: { Origin: 'http://localhost', Cookie: `sorocart-session=${token}` }, body: '{' });
  expect((await save(malformed)).status).toBe(400); noWrites();
});

test('valid owner product changes succeed and preserve the ownership predicate', async () => {
  const product = { id: 'owned', name: 'Updated', description: null, priceAmount: 2, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 2, category: null, featured: false, compareAtPrice: null, createdAt: new Date('2026-01-01T00:00:00Z') };
  (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (prisma.product.findFirst as jest.Mock).mockResolvedValue(product);
  const response = await PATCH(request('products/owned', 'PATCH', { name: 'Updated' }), { params: Promise.resolve({ id: 'owned' }) });
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ product: { ...product, createdAt: '2026-01-01T00:00:00.000Z' } });
  (prisma.product.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
  expect((await DELETE(request('products/owned', 'DELETE'), { params: Promise.resolve({ id: 'owned' }) })).status).toBe(200);
  expect(prisma.product.deleteMany).toHaveBeenLastCalledWith({ where: { id: 'owned', store: { user: { publicKey: 'OWNER' } } } });
});
