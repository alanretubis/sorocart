/** @jest-environment node */
import { mockOwner } from '@/lib/auth/__tests__/testRequest';
import { prisma } from '@/lib/db/prisma';
import { POST as add } from '@/app/api/store/products/route';
import { PATCH } from '@/app/api/store/products/[id]/route';
import { ensureFirstStore } from '@/lib/stores/create';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  ownerSession: { findFirst: jest.fn() }, store: { findFirst: jest.fn() },
  product: { create: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() }, $transaction: jest.fn(), $queryRaw: jest.fn(), $executeRaw: jest.fn(),
} }));
jest.mock('@/lib/plans/limits', () => ({ ...jest.requireActual('@/lib/plans/limits'), assertPlanRoom: jest.fn() }));
jest.mock('@/lib/stores/create', () => ({ ensureFirstStore: jest.fn() }));
const token = 'a'.repeat(64);
const call = (method: string, body: unknown, path = 'products') => new Request(`http://localhost/api/store/${path}`, {
  method, headers: { Origin: 'http://localhost', Cookie: `sorocart-session=${token}` }, body: JSON.stringify(body),
});
const stored = { id: 'p1', priceAmount: 10, compareAtPrice: 15, createdAt: new Date('2026-01-02T03:04:05Z') };
const patch = (body: Record<string, unknown>) => PATCH(call('PATCH', { storeId: 's2', ...body }, 'products/p1'), { params: Promise.resolve({ id: 'p1' }) });
beforeEach(() => {
  jest.resetAllMocks(); process.env.NEXTAUTH_URL = 'http://localhost';
  mockOwner(prisma, { userId: 'OWNER' });
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (ensureFirstStore as jest.Mock).mockResolvedValue({ id: 's' });
  (prisma.product.findFirst as jest.Mock).mockResolvedValue(stored);
  (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  mockStoreTable(prisma.store.findFirst as jest.Mock);
});

test('POST rejects an invalid pair without writing and returns merchandising fields otherwise', async () => {
  expect((await add(call('POST', { publicKey: 'OWNER', name: 'X', priceAmount: 10, compareAtPrice: 10 }))).status).toBe(400);
  expect(prisma.product.create).not.toHaveBeenCalled();
  (prisma.product.create as jest.Mock).mockResolvedValue({ ...stored, name: 'X', description: null, priceAssetCode: 'XLM', imageUrl: null, inventory: 0, lowStockThreshold: 5, category: 'Mugs', featured: true });
  const res = await add(call('POST', { publicKey: 'OWNER', name: 'X', priceAmount: 10, compareAtPrice: 15, category: 'Mugs', featured: true }));
  expect(res.status).toBe(201);
  expect((await res.json()).product).toMatchObject({ category: 'Mugs', featured: true, compareAtPrice: 15, createdAt: '2026-01-02T03:04:05.000Z' });
});

test('a price-only PATCH above the stored compare-at amount is rejected with no write', async () => {
  expect((await patch({ priceAmount: 15 })).status).toBe(400);
  expect((await patch({ priceAmount: 20 })).status).toBe(400);
  expect(prisma.product.updateMany).not.toHaveBeenCalled();
});

test('a compare-at-only PATCH is checked against the stored price; null clears it', async () => {
  expect((await patch({ compareAtPrice: 10 })).status).toBe(400);
  expect(prisma.product.updateMany).not.toHaveBeenCalled();
  expect((await patch({ compareAtPrice: null })).status).toBe(200);
  expect(prisma.product.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { compareAtPrice: null } }));
});

test('price pair validation locks the row first, is ownership scoped, and foreign ids stay a uniform 404', async () => {
  (prisma.product.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await patch({ priceAmount: 5 })).status).toBe(404);
  expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  expect(prisma.product.findFirst).toHaveBeenCalledWith({ where: { id: 'p1', storeId: 's2' } });
  expect((prisma.$queryRaw as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((prisma.product.findFirst as jest.Mock).mock.invocationCallOrder[0]);
  expect(prisma.product.updateMany).not.toHaveBeenCalled();
});

test("the row lock is scoped to the owner's verified store so another wallet cannot hold it", async () => {
  await patch({ priceAmount: 5 });
  const [strings, ...values] = (prisma.$queryRaw as jest.Mock).mock.calls[0];
  const sql = (strings as string[]).join('?');
  expect(sql).toMatch(/FOR UPDATE/);
  expect(sql).toMatch(/"storeId"/);
  expect(values).toEqual(['p1', 's2']);
});

test('PATCHes that leave the pair alone do not lock or read first and preserve omitted fields', async () => {
  expect((await patch({ category: '  Home ', featured: true })).status).toBe(200);
  expect(prisma.$queryRaw).not.toHaveBeenCalled();
  expect(prisma.product.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', storeId: 's2' }, data: { category: 'Home', featured: true } });
});

test('a valid pair edit succeeds', async () => {
  expect((await patch({ priceAmount: 12, compareAtPrice: 20 })).status).toBe(200);
});

test('POST without a storeId creates the product in the first store; with one, in that store', async () => {
  (prisma.product.create as jest.Mock).mockResolvedValue({ ...stored, name: 'X', description: null, priceAssetCode: 'XLM', imageUrl: null, inventory: 0, lowStockThreshold: 5, category: null, featured: false });
  await add(call('POST', { name: 'X', priceAmount: 10 }));
  expect(ensureFirstStore).toHaveBeenCalledWith('OWNER');
  expect((prisma.product.create as jest.Mock).mock.calls[0][0].data.storeId).toBe('s');
  await add(call('POST', { storeId: 's2', name: 'X', priceAmount: 10 }));
  expect((prisma.product.create as jest.Mock).mock.calls[1][0].data.storeId).toBe('s2');
  expect(ensureFirstStore).toHaveBeenCalledTimes(1);
});

test("another wallet's storeId is 404 Store not found. for create and edit, with no write and no store created", async () => {
  for (const res of [await add(call('POST', { storeId: 's-foreign', name: 'X', priceAmount: 10 })), await patch({ storeId: 's-foreign', name: 'X' })]) {
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Store not found.');
  }
  expect(prisma.product.create).not.toHaveBeenCalled();
  expect(prisma.product.updateMany).not.toHaveBeenCalled();
  expect(ensureFirstStore).not.toHaveBeenCalled();
});

test('an invalid product never creates the first store', async () => {
  expect((await add(call('POST', { name: '', priceAmount: 10 }))).status).toBe(400);
  expect(ensureFirstStore).not.toHaveBeenCalled();
});
