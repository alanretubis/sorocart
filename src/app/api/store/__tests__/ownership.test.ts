/** @jest-environment node */
import { mockOwner } from '@/lib/auth/__tests__/testRequest';
import { prisma } from '@/lib/db/prisma';
import { ensureFirstStore } from '@/lib/stores/create';
import { GET as draft, POST as save } from '@/app/api/store/layout/route';
import { GET as published, POST as publish } from '@/app/api/store/published/route';
import { GET as products, POST as add } from '@/app/api/store/products/route';
import { PATCH, DELETE } from '@/app/api/store/products/[id]/route';
import { GET as contacts, POST as contact } from '@/app/api/store/contact/route';
import { GET as subscriptions, POST as subscribe } from '@/app/api/store/newsletter/route';
import { GET as orders } from '@/app/api/store/orders/route';
import { PATCH as changeOrder } from '@/app/api/store/orders/[number]/route';
import { GET as discounts, POST as addDiscount } from '@/app/api/store/discounts/route';
import { PATCH as toggleDiscount } from '@/app/api/store/discounts/[id]/route';
import { GET as issueCounts } from '@/app/api/store/issues/route';
import { GET as issueThread } from '@/app/api/store/orders/[number]/issue/route';
import { POST as issueMessage } from '@/app/api/store/orders/[number]/issue/messages/route';
import { POST as issuePropose } from '@/app/api/store/orders/[number]/issue/propose/route';
import { GET as refunds, POST as recordRefund } from '@/app/api/store/orders/[number]/refunds/route';
import { POST as prepareRefund } from '@/app/api/store/orders/[number]/refunds/prepare/route';
import { GET as paymentSettings, PATCH as savePaymentSettings } from '@/app/api/store/payment-settings/route';
import { GET as billing, POST as enroll } from '@/app/api/store/billing/route';
import { GET as statements } from '@/app/api/store/billing/statements/route';
import { GET as google, PUT as saveGoogle, DELETE as clearGoogle } from '@/app/api/store/google-sign-in/route';
import { getPaymentSettings } from '@/lib/paymentSettings';
import { readMerchantBilling } from '@/lib/platformAdmin/merchant';
import { readStatements } from '@/lib/platformAdmin/statements';
import { readStoreGoogleSettings } from '@/lib/shopper/storeGoogleSettings';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  ownerSession: { findFirst: jest.fn() }, user: { upsert: jest.fn() },
  store: { findFirst: jest.fn(), findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn(), create: jest.fn() },
  storeHandleRedirect: { findUnique: jest.fn() },
  product: { create: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
  contactSubmission: { create: jest.fn(), count: jest.fn() },
  newsletterSubscription: { upsert: jest.fn(), count: jest.fn() }, $transaction: jest.fn(),
  // Billing is not required (no policy): publishing and the storefront behave as before.
  platformBillingPolicy: { findFirst: jest.fn() }, $queryRaw: jest.fn(), $executeRaw: jest.fn(),
} }));
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));
import { loadStoreBilling } from '@/lib/billing/status';
jest.mock('@/lib/plans/limits', () => ({ ...jest.requireActual('@/lib/plans/limits'), assertPlanRoom: jest.fn() }));
jest.mock('@/lib/stores/create', () => ({ ensureFirstStore: jest.fn() }));
jest.mock('@/lib/paymentSettings', () => ({ ...jest.requireActual('@/lib/paymentSettings'), getPaymentSettings: jest.fn() }));
jest.mock('@/lib/platformAdmin/merchant', () => ({ ...jest.requireActual('@/lib/platformAdmin/merchant'), readMerchantBilling: jest.fn() }));
jest.mock('@/lib/platformAdmin/statements', () => ({ ...jest.requireActual('@/lib/platformAdmin/statements'), readStatements: jest.fn() }));
jest.mock('@/lib/shopper/storeGoogleSettings', () => ({ ...jest.requireActual('@/lib/shopper/storeGoogleSettings'), readStoreGoogleSettings: jest.fn() }));

// Two stores of account OWNER (s-own first, s-own-2 second) and one of FOREIGN; WALLETLESS has none. Each
// account's wallet has the account's id.
const STORES = [
  { id: 's-own', handle: 'own', userId: 'OWNER', createdAt: new Date('2026-01-01T00:00:00Z') },
  { id: 's-own-2', handle: 'own-2', userId: 'OWNER', createdAt: new Date('2026-02-01T00:00:00Z') },
  { id: 's-foreign', handle: 'foreign', userId: 'FOREIGN', createdAt: new Date('2026-01-01T00:00:00Z') },
];
const row = (s: (typeof STORES)[number]) => ({
  id: s.id, handle: s.handle, name: s.handle, createdAt: s.createdAt, userId: s.userId, user: { publicKey: s.userId },
  layout: [{ id: 'h1', type: 'HERO', position: 0, props: {} }], theme: {}, pages: null, navigation: null, publishedLayout: null,
});
type StoreWhere = { id?: unknown; userId?: string };
const findStore = async ({ where }: { where: StoreWhere }) => {
  const match = STORES.find((s) => (where.id === undefined || s.id === where.id) && (where.userId === undefined || s.userId === where.userId));
  return match ? row(match) : null;
};

const token = 'a'.repeat(64);
// Query added to every request URL (a client sending storeId in the query of a write).
let extraQuery = '';
// Headers added to every request (the account the page says it is working as).
let extraHeaders: Record<string, string> = {};
const request = (path: string, method = 'GET', body?: unknown, cookie = true, origin = 'http://localhost') => new Request(`http://localhost/api/store/${path}${extraQuery ? `${path.includes('?') ? '&' : '?'}${extraQuery}` : ''}`, {
  method, headers: { Origin: origin, ...(cookie ? { Cookie: `sorocart-session=${token}` } : {}), ...extraHeaders },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const id = (value: string) => ({ params: Promise.resolve({ id: value }) });
const num = (value: string) => ({ params: Promise.resolve({ number: value }) });
const noWrites = () => {
  for (const fn of [prisma.user.upsert, prisma.store.upsert, prisma.store.create, prisma.store.update, prisma.product.create, prisma.product.updateMany, prisma.product.deleteMany, prisma.contactSubmission.create, prisma.newsletterSubscription.upsert, ensureFirstStore]) expect(fn).not.toHaveBeenCalled();
};
let wallet = 'OWNER';
beforeEach(() => {
  jest.resetAllMocks(); process.env.NEXTAUTH_URL = 'http://localhost'; wallet = 'OWNER'; extraQuery = ''; extraHeaders = {};
  mockOwner(prisma, () => ({ userId: wallet }));
  (prisma.$transaction as jest.Mock).mockImplementation((fn) => fn(prisma));
  (loadStoreBilling as jest.Mock).mockResolvedValue({ status: 'NOT_REQUIRED', until: null, plan: null });
  (prisma.store.findFirst as jest.Mock).mockImplementation(findStore);
  (prisma.store.findUnique as jest.Mock).mockImplementation(findStore);
  (ensureFirstStore as jest.Mock).mockResolvedValue({ id: 's-own', handle: 'own', name: '', ownerWallet: 'OWNER', createdAt: new Date() });
});

// Every owner surface, called with the given storeId (undefined leaves it out).
const ownerCalls = (storeId: unknown, cookie = true) => {
  const q = storeId === undefined ? '' : `?storeId=${encodeURIComponent(String(storeId))}`;
  const b = (extra: Record<string, unknown> = {}) => (storeId === undefined ? extra : { ...extra, storeId });
  return [
    ['layout GET', () => draft(request(`layout${q}`, 'GET', undefined, cookie))],
    ['layout POST', () => save(request('layout', 'POST', b({ layout: [], theme: {} }), cookie))],
    ['publish', () => publish(request('published', 'POST', b(), cookie))],
    ['products POST', () => add(request('products', 'POST', b({ name: 'X', priceAmount: 1 }), cookie))],
    ['products PATCH', () => PATCH(request('products/p1', 'PATCH', b({ name: 'X' }), cookie), id('p1'))],
    ['products DELETE', () => DELETE(request('products/p1', 'DELETE', storeId === undefined ? undefined : b(), cookie), id('p1'))],
    ['contact GET', () => contacts(request(`contact${q}`, 'GET', undefined, cookie))],
    ['newsletter GET', () => subscriptions(request(`newsletter${q}`, 'GET', undefined, cookie))],
    ['orders GET', () => orders(request(`orders${q}`, 'GET', undefined, cookie))],
    ['orders PATCH', () => changeOrder(request('orders/1', 'PATCH', b({ action: 'cancel' }), cookie), num('1'))],
    ['discounts GET', () => discounts(request(`discounts${q}`, 'GET', undefined, cookie))],
    ['discounts POST', () => addDiscount(request('discounts', 'POST', b({ code: 'SAVE10', kind: 'PERCENT', percent: 10 }), cookie))],
    ['discounts PATCH', () => toggleDiscount(request('discounts/d1', 'PATCH', b({ active: false }), cookie), id('d1'))],
    ['issues GET', () => issueCounts(request(`issues${q}`, 'GET', undefined, cookie))],
    ['issue GET', () => issueThread(request(`orders/1/issue${q}`, 'GET', undefined, cookie), num('1'))],
    ['issue message', () => issueMessage(request('orders/1/issue/messages', 'POST', b({ body: 'Hi' }), cookie), num('1'))],
    ['issue propose', () => issuePropose(request('orders/1/issue/propose', 'POST', b({ outcome: 'REFUND', body: 'Hi' }), cookie), num('1'))],
    ['refunds GET', () => refunds(request(`orders/1/refunds${q}`, 'GET', undefined, cookie), num('1'))],
    ['refunds POST', () => recordRefund(request('orders/1/refunds', 'POST', b({ txHash: 'a' }), cookie), num('1'))],
    ['refunds prepare', () => prepareRefund(request('orders/1/refunds/prepare', 'POST', b({ originalPaymentTxHash: 'a' }), cookie), num('1'))],
    ['payment-settings GET', () => paymentSettings(request(`payment-settings${q}`, 'GET', undefined, cookie))],
    ['payment-settings PATCH', () => savePaymentSettings(request('payment-settings', 'PATCH', b({ address: null }), cookie))],
    ['billing GET', () => billing(request(`billing${q}`, 'GET', undefined, cookie))],
    ['billing POST', () => enroll(request('billing', 'POST', b({ id: 'plan' }), cookie))],
    ['statements GET', () => statements(request(`billing/statements${q}`, 'GET', undefined, cookie))],
    ['google GET', () => google(request(`google-sign-in${q}`, 'GET', undefined, cookie))],
    ['google PUT', () => saveGoogle(request('google-sign-in', 'PUT', b({ clientId: 'x', clientSecret: 'y' }), cookie))],
    ['google DELETE', () => clearGoogle(request('google-sign-in', 'DELETE', storeId === undefined ? undefined : b(), cookie))],
  ] as const;
};

test('all owner-only surfaces reject an anonymous request without writing data', async () => {
  for (const [name, call] of ownerCalls('s-own', false)) {
    const response = await call();
    expect([name, response.status]).toEqual([name, 401]);
    expect(response.headers.get('cache-control')).toContain('no-store');
  }
  noWrites(); expect(prisma.store.findFirst).not.toHaveBeenCalled();
});

const ACCOUNT_CHANGED = { error: 'You are now signed in to a different account. Reload this page to continue.', code: 'account_changed' };

// Tabs share the session cookie: a page still working as another account is refused, whether or not it names a store.
test.each([[undefined], ['s-own']])('a request for another account than the session\'s (storeId %j) is 409 account_changed on every owner surface, before any read or write', async (storeId) => {
  extraHeaders = { 'X-SoroCart-Account': 'FOREIGN' };
  for (const [name, call] of ownerCalls(storeId)) {
    const response = await call();
    expect([name, response.status, await response.json()]).toEqual([name, 409, ACCOUNT_CHANGED]);
  }
  noWrites();
  for (const read of [prisma.store.findFirst, prisma.store.findUnique, prisma.product.findFirst, prisma.product.findMany, prisma.contactSubmission.count, prisma.newsletterSubscription.count, getPaymentSettings, readMerchantBilling, readStatements, readStoreGoogleSettings, prisma.$transaction]) expect(read).not.toHaveBeenCalled();
});

test('the account header never selects an account: without a session it is 401, and a store of the named account stays 404', async () => {
  extraHeaders = { 'X-SoroCart-Account': 'OWNER' };
  expect((await draft(request('layout', 'GET', undefined, false))).status).toBe(401);
  expect((await save(request('layout', 'POST', { layout: [], theme: {}, storeId: 's-foreign' }))).status).toBe(404);
  noWrites();
});

test('a save for the session\'s own account, or without the header, is saved as before', async () => {
  (prisma.store.update as jest.Mock).mockResolvedValue({ id: 's-own' });
  for (const headers of [{ 'X-SoroCart-Account': 'OWNER' }, {}] as Record<string, string>[]) {
    extraHeaders = headers;
    expect((await save(request('layout', 'POST', { layout: [], theme: {} }))).status).toBe(200);
  }
  expect(prisma.store.update).toHaveBeenCalledTimes(2);
});

test.each([['s-foreign'], ['s-missing'], [''], [42], [null]])('storeId %j that the session wallet does not own is 404 Store not found. on every owner surface', async (storeId) => {
  for (const [name, call] of ownerCalls(storeId)) {
    const response = await call();
    expect([name, response.status, (await response.json()).error]).toEqual([name, 404, 'Store not found.']);
  }
  noWrites();
});

test('a write with storeId in the query but not in the body is 400 on every owner write route', async () => {
  extraQuery = 'storeId=s-own-2';
  const writes = ownerCalls(undefined).filter(([name]) => !name.endsWith('GET'));
  expect(writes.length).toBeGreaterThan(10);
  for (const [name, call] of writes) {
    const response = await call();
    expect([name, response.status, (await response.json()).error]).toEqual([name, 400, 'Send storeId in the request body.']);
  }
  noWrites();
});

test('a write with storeId in both the query and the body uses the body', async () => {
  extraQuery = 'storeId=s-own';
  (prisma.store.update as jest.Mock).mockResolvedValue({ id: 's-own-2' });
  expect((await save(request('layout', 'POST', { storeId: 's-own-2', layout: [], theme: {} }))).status).toBe(200);
  expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-own-2' } }));
});

test('the ownership check looks the store up by id and session account together', async () => {
  await draft(request('layout?storeId=s-foreign'));
  expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-foreign', userId: 'OWNER' } }));
});

test('a legacy publicKey naming another wallet is ignored; the session wallet and storeId decide', async () => {
  const response = await draft(request('layout?storeId=s-own&publicKey=FOREIGN'));
  expect(response.status).toBe(200);
  (prisma.store.update as jest.Mock).mockResolvedValue({ id: 's-own' });
  expect((await save(request('layout', 'POST', { storeId: 's-own', publicKey: 'FOREIGN', layout: [], theme: {} }))).status).toBe(200);
  expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-own' } }));
});

test("the owner's own stores are reachable by storeId, including a second store", async () => {
  (prisma.store.update as jest.Mock).mockResolvedValue({ id: 's-own-2' });
  const response = await save(request('layout', 'POST', { storeId: 's-own-2', layout: [], theme: {} }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true, storeId: 's-own-2' });
  expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-own-2' } }));
  expect(ensureFirstStore).not.toHaveBeenCalled();
  (prisma.store.update as jest.Mock).mockClear();
  expect((await publish(request('published', 'POST', { storeId: 's-own-2' }))).status).toBe(200);
  expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-own-2' } }));
  (prisma.contactSubmission.count as jest.Mock).mockResolvedValue(3);
  expect(await (await contacts(request('contact?storeId=s-own-2'))).json()).toEqual({ count: 3 });
  expect(prisma.contactSubmission.count).toHaveBeenCalledWith({ where: { storeId: 's-own-2' } });
  (prisma.newsletterSubscription.count as jest.Mock).mockResolvedValue(4);
  expect(await (await subscriptions(request('newsletter?storeId=s-own-2'))).json()).toEqual({ count: 4 });
  expect(prisma.newsletterSubscription.count).toHaveBeenCalledWith({ where: { storeId: 's-own-2' } });
  (prisma.product.create as jest.Mock).mockResolvedValue({ id: 'p', name: 'X', description: null, priceAmount: 1, priceAssetCode: 'XLM', imageUrl: null, inventory: null, lowStockThreshold: null, category: null, featured: false, compareAtPrice: null, createdAt: new Date() });
  expect((await add(request('products', 'POST', { storeId: 's-own-2', name: 'X', priceAmount: 1 }))).status).toBe(201);
  expect((prisma.product.create as jest.Mock).mock.calls[0][0].data.storeId).toBe('s-own-2');
});

test("without a storeId, reads go to the session wallet's first store", async () => {
  (prisma.contactSubmission.count as jest.Mock).mockResolvedValue(2);
  expect(await (await contacts(request('contact'))).json()).toEqual({ count: 2 });
  expect(prisma.contactSubmission.count).toHaveBeenCalledWith({ where: { storeId: 's-own' } });
  expect(ensureFirstStore).not.toHaveBeenCalled();
});

test('without a storeId, a write from a wallet with no store (other than a first save) gets 404 and nothing is created', async () => {
  wallet = 'WALLETLESS';
  const notFound = async (response: Response, error: string) => {
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe(error);
  };
  // Publish and discount create keep the messages they gave a wallet with no store before stores were explicit.
  await notFound(await publish(request('published', 'POST', {})), 'Add at least one block before publishing.');
  await notFound(await addDiscount(request('discounts', 'POST', { code: 'SAVE10', kind: 'PERCENT', percent: 10 })), 'Save your store first, then add codes.');
  await notFound(await changeOrder(request('orders/1', 'PATCH', { action: 'cancel' }), num('1')), 'Store not found.');
  // An explicit storeId the wallet does not own is still the uniform 404.
  await notFound(await publish(request('published', 'POST', { storeId: 's-own' })), 'Store not found.');
  await notFound(await addDiscount(request('discounts', 'POST', { storeId: 's-missing', code: 'SAVE10', kind: 'PERCENT', percent: 10 })), 'Store not found.');
  noWrites();
});

test('without a storeId, owner reads from a wallet with no store answer as they did before stores were explicit', async () => {
  wallet = 'WALLETLESS';
  const ok = async (response: Response, body: unknown) => {
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(body);
  };
  await ok(await draft(request('layout')), { layout: [], theme: {}, pages: [], navigation: null });
  await ok(await contacts(request('contact')), { count: 0 });
  await ok(await subscriptions(request('newsletter')), { count: 0 });
  await ok(await orders(request('orders')), { orders: [], pendingCount: 0, truncated: false, issueCount: 0, unreadIssueCount: 0 });
  await ok(await discounts(request('discounts')), { discounts: [] });
  await ok(await issueCounts(request('issues')), { unread: 0, open: 0 });
  for (const response of [await issueThread(request('orders/1/issue'), num('1')), await refunds(request('orders/1/refunds'), num('1'))]) {
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Order not found');
  }
  (getPaymentSettings as jest.Mock).mockResolvedValue({ address: 'WALLETLESS', isDefault: true, warnings: [] });
  await ok(await paymentSettings(request('payment-settings')), { address: 'WALLETLESS', isDefault: true, warnings: [] });
  expect(getPaymentSettings).toHaveBeenCalledWith(null, 'WALLETLESS');
  (readMerchantBilling as jest.Mock).mockResolvedValue({ hasStore: false });
  await ok(await billing(request('billing')), { hasStore: false });
  expect(readMerchantBilling).toHaveBeenCalledWith(null);
  (readStatements as jest.Mock).mockResolvedValue({ statements: [], page: 1, hasNext: false });
  await ok(await statements(request('billing/statements')), { statements: [], page: 1, hasNext: false });
  expect(readStatements).toHaveBeenCalledWith(expect.any(URLSearchParams), null);
  (readStoreGoogleSettings as jest.Mock).mockResolvedValue({ configured: false });
  await ok(await google(request('google-sign-in')), { configured: false });
  expect(readStoreGoogleSettings).toHaveBeenCalledWith(null);
  noWrites();
});

test('the same reads with an explicit storeId the wallet does not own are still 404 Store not found.', async () => {
  wallet = 'WALLETLESS';
  for (const response of [await draft(request('layout?storeId=s-own')), await orders(request('orders?storeId=s-own')), await paymentSettings(request('payment-settings?storeId=s-own'))]) {
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('Store not found.');
  }
});

test('a write with no session, or from a foreign origin, is 401/403 before its body is read, even when the body is malformed', async () => {
  const raw = (path: string, method: string, cookie: boolean, origin = 'http://localhost') => new Request(`http://localhost/api/store/${path}`, {
    method, headers: { Origin: origin, ...(cookie ? { Cookie: `sorocart-session=${token}` } : {}) }, body: '{',
  });
  const writes = [
    (c: boolean, o?: string) => save(raw('layout', 'POST', c, o)),
    (c: boolean, o?: string) => publish(raw('published', 'POST', c, o)),
    (c: boolean, o?: string) => add(raw('products', 'POST', c, o)),
    (c: boolean, o?: string) => PATCH(raw('products/p1', 'PATCH', c, o), id('p1')),
    (c: boolean, o?: string) => DELETE(raw('products/p1', 'DELETE', c, o), id('p1')),
    (c: boolean, o?: string) => changeOrder(raw('orders/1', 'PATCH', c, o), num('1')),
    (c: boolean, o?: string) => addDiscount(raw('discounts', 'POST', c, o)),
    (c: boolean, o?: string) => toggleDiscount(raw('discounts/d1', 'PATCH', c, o), id('d1')),
    (c: boolean, o?: string) => issueMessage(raw('orders/1/issue/messages', 'POST', c, o), num('1')),
    (c: boolean, o?: string) => issuePropose(raw('orders/1/issue/propose', 'POST', c, o), num('1')),
    (c: boolean, o?: string) => recordRefund(raw('orders/1/refunds', 'POST', c, o), num('1')),
    (c: boolean, o?: string) => prepareRefund(raw('orders/1/refunds/prepare', 'POST', c, o), num('1')),
    (c: boolean, o?: string) => savePaymentSettings(raw('payment-settings', 'PATCH', c, o)),
    (c: boolean, o?: string) => enroll(raw('billing', 'POST', c, o)),
    (c: boolean, o?: string) => saveGoogle(raw('google-sign-in', 'PUT', c, o)),
    (c: boolean, o?: string) => clearGoogle(raw('google-sign-in', 'DELETE', c, o)),
  ];
  mockOwner(prisma, null);
  for (const [i, call] of writes.entries()) expect([i, (await call(false)).status]).toEqual([i, 401]);
  mockOwner(prisma, { userId: 'OWNER' });
  for (const [i, call] of writes.entries()) expect([i, (await call(true, 'https://evil.example')).status]).toEqual([i, 403]);
  noWrites();
});

test('without a storeId, the first-save routes use (and may create) the first store', async () => {
  wallet = 'WALLETLESS';
  (ensureFirstStore as jest.Mock).mockResolvedValue({ id: 's-new', handle: 'my-store', name: '', ownerWallet: 'WALLETLESS', createdAt: new Date() });
  (prisma.store.update as jest.Mock).mockResolvedValue({ id: 's-new' });
  expect(await (await save(request('layout', 'POST', { layout: [], theme: { brandName: 'Cedar Goods' } }))).json()).toEqual({ success: true, storeId: 's-new' });
  // The first store's handle comes from the store name in the save.
  expect(ensureFirstStore).toHaveBeenCalledWith('WALLETLESS', 'Cedar Goods');
  expect(prisma.store.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-new' } }));
});

test('missing or foreign product ids use the store-constrained mutation and the same 404', async () => {
  (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  (prisma.product.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
  for (const productId of ['missing', 'foreign']) {
    expect((await PATCH(request(`products/${productId}`, 'PATCH', { storeId: 's-own', name: 'Changed' }), id(productId))).status).toBe(404);
    expect((await DELETE(request(`products/${productId}`, 'DELETE', { storeId: 's-own' }), id(productId))).status).toBe(404);
  }
  expect(prisma.product.updateMany).toHaveBeenCalledWith({ where: { id: 'foreign', storeId: 's-own' }, data: { name: 'Changed' } });
  expect(prisma.product.deleteMany).toHaveBeenCalledWith({ where: { id: 'foreign', storeId: 's-own' } });
  expect(prisma.product.findFirst).not.toHaveBeenCalled();
});

test('cross-origin writes are rejected even with a valid session and an owned store', async () => {
  for (const response of [
    await publish(request('published', 'POST', { storeId: 's-own' }, true, 'https://evil.example')),
    await save(request('layout', 'POST', { storeId: 's-own', layout: [], theme: {} }, true, 'https://evil.example')),
    await toggleDiscount(request('discounts/d1', 'PATCH', { storeId: 's-own', active: false }, true, 'https://evil.example'), id('d1')),
    await contact(request('contact', 'POST', {}, true, 'https://evil.example')),
    await subscribe(request('newsletter', 'POST', {}, true, 'https://evil.example')),
  ]) expect(response.status).toBe(403);
  noWrites();
});

test('public catalog and published snapshot remain readable without a session', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.store.findUnique as jest.Mock).mockResolvedValue(null);
  expect((await published(request('published?store=own', 'GET', undefined, false))).status).toBe(200);
  expect((await products(request('products?store=own', 'GET', undefined, false))).status).toBe(200);
  expect((await published(request('published?publicKey=OWNER', 'GET', undefined, false))).status).toBe(200);
  expect((await products(request('products?publicKey=OWNER', 'GET', undefined, false))).status).toBe(200);
  expect(prisma.ownerSession.findFirst).not.toHaveBeenCalled();
});

test('anonymous contact submissions require a published store, never create stores and retain neutral failure', async () => {
  // `store` is the handle; the route reads the resolved store by id.
  const body = { store: 'own', name: 'Shopper', email: 'a@b.co', message: 'Hello' };
  const ref = { id: 's1', handle: 'own', name: null, createdAt: new Date(0), user: { publicKey: 'OWNER' } };
  const byHandleThenId = (publishedLayout: unknown) => (prisma.store.findUnique as jest.Mock)
    .mockImplementation(async ({ where }: { where: { id?: string; handle?: string } }) => (where.handle === 'own' || where.id === 's1' ? { ...ref, publishedLayout } : null));
  (prisma.store.findUnique as jest.Mock).mockResolvedValue(null);
  expect((await contact(request('contact', 'POST', { ...body, store: 'nobody' }, false))).status).toBe(404);
  byHandleThenId(null);
  expect((await contact(request('contact', 'POST', body, false))).status).toBe(404);
  noWrites();
  byHandleThenId([]);
  expect((await contact(request('contact', 'POST', body, false))).status).toBe(201);
  expect(prisma.user.upsert).not.toHaveBeenCalled(); expect(prisma.store.upsert).not.toHaveBeenCalled();
});

test('malformed protected bodies fail without leaking exceptions', async () => {
  const malformed = new Request('http://localhost/api/store/layout', { method: 'POST', headers: { Origin: 'http://localhost', Cookie: `sorocart-session=${token}` }, body: '{' });
  expect((await save(malformed)).status).toBe(400); noWrites();
});

test('valid owner product changes succeed and preserve the store predicate', async () => {
  const product = { id: 'owned', name: 'Updated', description: null, priceAmount: 2, priceAssetCode: 'XLM', imageUrl: null, inventory: 5, lowStockThreshold: 2, category: null, featured: false, compareAtPrice: null, createdAt: new Date('2026-01-01T00:00:00Z') };
  (prisma.product.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (prisma.product.findFirst as jest.Mock).mockResolvedValue(product);
  const response = await PATCH(request('products/owned', 'PATCH', { storeId: 's-own-2', name: 'Updated' }), id('owned'));
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ product: { ...product, createdAt: '2026-01-01T00:00:00.000Z' } });
  expect(prisma.product.updateMany).toHaveBeenLastCalledWith({ where: { id: 'owned', storeId: 's-own-2' }, data: { name: 'Updated' } });
  (prisma.product.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
  expect((await DELETE(request('products/owned', 'DELETE', { storeId: 's-own-2' }), id('owned'))).status).toBe(200);
  expect(prisma.product.deleteMany).toHaveBeenLastCalledWith({ where: { id: 'owned', storeId: 's-own-2' } });
  // A DELETE with no body falls back to the first store.
  expect((await DELETE(request('products/owned', 'DELETE'), id('owned'))).status).toBe(200);
  expect(prisma.product.deleteMany).toHaveBeenLastCalledWith({ where: { id: 'owned', storeId: 's-own' } });
});

describe('owner reads of the catalog and publish status by storeId', () => {
  const ownerReads = (q: string, cookie = true) => [
    ['products GET', () => products(request(`products${q}`, 'GET', undefined, cookie))],
    ['published GET', () => published(request(`published${q}`, 'GET', undefined, cookie))],
  ] as const;

  test('need a session', async () => {
    for (const [name, call] of ownerReads('?storeId=s-own', false)) {
      const response = await call();
      expect([name, response.status]).toEqual([name, 401]);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
  });

  test.each([['s-foreign'], ['s-missing'], ['']])('a storeId %j the wallet does not own is 404 Store not found.', async (storeId) => {
    for (const [name, call] of ownerReads(`?storeId=${storeId}&publicKey=OWNER`)) {
      const response = await call();
      expect([name, response.status, (await response.json()).error]).toEqual([name, 404, 'Store not found.']);
    }
    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  test('read only the selected store, never cached, even with a publicKey naming the first store', async () => {
    (prisma.product.findMany as jest.Mock).mockResolvedValue([]);
    const list = await products(request('products?storeId=s-own-2&publicKey=OWNER'));
    expect(list.status).toBe(200);
    expect(list.headers.get('cache-control')).toContain('no-store');
    expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId: 's-own-2' } }));
    const status = await published(request('published?storeId=s-own-2'));
    expect(status.status).toBe(200);
    expect(status.headers.get('cache-control')).toContain('no-store');
    expect(await status.json()).toMatchObject({ publishedAt: null });
    expect(prisma.store.findUnique).toHaveBeenLastCalledWith({ where: { id: 's-own-2' } });
  });
});
