/** @jest-environment node */
import { mockOwner } from '@/lib/auth/__tests__/testRequest';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { createStore, renameHandle } from '@/lib/stores/create';
import { storeLimitOf } from '@/lib/plans/limits';
import { storesOf } from '@/lib/stores/queries';
import { GET, POST } from '@/app/api/stores/route';
import { GET as GET_HANDLE } from '@/app/api/stores/handle/route';
import { PATCH } from '@/app/api/stores/[storeId]/handle/route';
import { mockStoreTable } from '@/lib/auth/__tests__/testStores';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    ownerSession: { findFirst: jest.fn() },
    store: { findFirst: jest.fn(), findUnique: jest.fn() },
    storeHandleRedirect: { findUnique: jest.fn() },
  },
}));
jest.mock('@/lib/stores/create', () => ({ ...jest.requireActual('@/lib/stores/create'), createStore: jest.fn(), renameHandle: jest.fn() }));
jest.mock('@/lib/stores/queries', () => ({ ...jest.requireActual('@/lib/stores/queries'), storesOf: jest.fn() }));
jest.mock('@/lib/plans/limits', () => ({ storeLimitOf: jest.fn() }));

const ORIGIN = 'http://localhost';
const token = 'a'.repeat(64);
const ref = (id: string, handle: string, name = '') => ({ id, handle, name, ownerId: 'OWNER', ownerWallet: 'OWNER', createdAt: new Date() });
type Over = { origin?: string; cookie?: string };
const req = (method: string, path: string, body?: unknown, over: Over = {}) => new Request(`${ORIGIN}/api/stores${path}`, {
  method, headers: { Origin: over.origin ?? ORIGIN, Cookie: over.cookie ?? `sorocart-session=${token}` }, body: body === undefined ? undefined : JSON.stringify(body),
});
const patch = (storeId: string, body: unknown, over: Over = {}) => PATCH(req('PATCH', `/${storeId}/handle`, body, over), { params: Promise.resolve({ storeId }) });
const available = (query: string, over: Over = {}) => GET_HANDLE(req('GET', `/handle${query}`, undefined, over));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = ORIGIN;
  mockOwner(prisma, () => ({ userId: 'OWNER' }));
  mockStoreTable(prisma.store.findFirst as jest.Mock);
  (storeLimitOf as jest.Mock).mockResolvedValue({ limit: 3, message: 'Full.' });
  (storesOf as jest.Mock).mockResolvedValue([ref('s1', 'first', 'First'), ref('s2', 'second')]);
  (createStore as jest.Mock).mockResolvedValue(ref('s3', 'cedar-goods', 'Cedar Goods'));
  (renameHandle as jest.Mock).mockResolvedValue(ref('s1', 'new-handle'));
});

describe('GET /api/stores', () => {
  test('lists the session account stores, first first, with the limit', async () => {
    const res = await GET(req('GET', ''));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      stores: [{ id: 's1', handle: 'first', name: 'First' }, { id: 's2', handle: 'second', name: '' }],
      limit: 3, limitMessage: 'Full.',
    });
    expect(storesOf).toHaveBeenCalledWith('OWNER');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });

  test('lists and creates by account for an account signed in by email without a wallet', async () => {
    mockOwner(prisma, { userId: 'acct-email', wallet: null, email: 'owner@example.com', method: 'EMAIL' });
    expect((await GET(req('GET', ''))).status).toBe(200);
    expect(storesOf).toHaveBeenCalledWith('acct-email');
    expect((await POST(req('POST', '', { name: 'Cedar Goods' }))).status).toBe(201);
    expect(createStore).toHaveBeenCalledWith('acct-email', { name: 'Cedar Goods', handle: undefined }, expect.any(Date));
  });

  test('needs an owner session', async () => {
    mockOwner(prisma, null);
    expect((await GET(req('GET', '', undefined, { cookie: '' }))).status).toBe(401);
    expect(storesOf).not.toHaveBeenCalled();
  });
});

test('a page working as another account is refused on every store route, and nothing is listed, created or renamed', async () => {
  const as = (request: Request) => { request.headers.set('X-SoroCart-Account', 'OTHER'); return request; };
  const answers = [
    await GET(as(req('GET', ''))),
    await POST(as(req('POST', '', { name: 'Cedar' }))),
    await GET_HANDLE(as(req('GET', '/handle?handle=cedar'))),
    await PATCH(as(req('PATCH', '/s1/handle', { handle: 'cedar' })), { params: Promise.resolve({ storeId: 's1' }) }),
  ];
  for (const res of answers) {
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('account_changed');
  }
  for (const fn of [storesOf, createStore, renameHandle, prisma.store.findFirst, prisma.store.findUnique]) expect(fn).not.toHaveBeenCalled();
});

describe('POST /api/stores', () => {
  test('creates a store and answers 201', async () => {
    const res = await POST(req('POST', '', { name: '  Cedar Goods ', handle: 'Cedar-Goods' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 's3', handle: 'cedar-goods', name: 'Cedar Goods' });
    expect(createStore).toHaveBeenCalledWith('OWNER', { name: 'Cedar Goods', handle: 'Cedar-Goods' }, expect.any(Date));
  });

  test('without a handle the handle is derived from the name', async () => {
    await POST(req('POST', '', { name: 'Cedar Goods' }));
    expect(createStore).toHaveBeenCalledWith('OWNER', { name: 'Cedar Goods', handle: undefined }, expect.any(Date));
  });

  test('at the cap it is a 409 with the limit message', async () => {
    (createStore as jest.Mock).mockRejectedValue(new ApiError(409, 'You have reached the store limit for your account.'));
    const res = await POST(req('POST', '', { name: 'Third' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('You have reached the store limit for your account.');
  });

  test('an invalid handle is a 400 with the handle message', async () => {
    (createStore as jest.Mock).mockImplementation(jest.requireActual('@/lib/stores/create').createStore);
    const res = await POST(req('POST', '', { name: 'Cedar', handle: 'admin' }));
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).error).toBe('string');
  });

  test('a missing or long name is a 400', async () => {
    for (const name of [undefined, '', '   ', 42]) {
      const res = await POST(req('POST', '', { name }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('Enter a store name.');
    }
    const long = await POST(req('POST', '', { name: 'x'.repeat(41) }));
    expect(long.status).toBe(400);
    expect((await long.json()).error).toBe('Store name is too long.');
    expect(createStore).not.toHaveBeenCalled();
  });

  test('a session and the Origin are checked before the body', async () => {
    expect((await POST(req('POST', '', { name: 'X' }, { origin: 'https://evil.example' }))).status).toBe(403);
    mockOwner(prisma, null);
    const noBody = new Request(`${ORIGIN}/api/stores`, { method: 'POST', headers: { Origin: ORIGIN } });
    expect((await POST(noBody)).status).toBe(401);
    expect(createStore).not.toHaveBeenCalled();
  });
});

describe('GET /api/stores/handle', () => {
  const taken = (store: { id: string } | null, redirect: { storeId: string } | null) => {
    (prisma.store.findUnique as jest.Mock).mockResolvedValue(store);
    (prisma.storeHandleRedirect.findUnique as jest.Mock).mockResolvedValue(redirect);
  };

  test('an account signed in by email without a wallet checks against its own store by storeId', async () => {
    mockOwner(prisma, { userId: 'OWNER', wallet: null, email: 'owner@example.com', method: 'EMAIL' });
    taken({ id: 's1' }, null);
    expect(await (await available('?handle=mine&storeId=s1')).json()).toEqual({ available: true, handle: 'mine' });
    expect((await available('?handle=mine&storeId=s-foreign')).status).toBe(404);
  });

  test('needs an owner session', async () => {
    mockOwner(prisma, null);
    expect((await available('?handle=cedar', { cookie: '' })).status).toBe(401);
  });

  test('a free handle is available, normalized', async () => {
    taken(null, null);
    const res = await available('?handle=Cedar-Goods');
    expect(await res.json()).toEqual({ available: true, handle: 'cedar-goods' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(prisma.store.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { handle: 'cedar-goods' } }));
  });

  test('Cedar-Goods is taken when cedar-goods exists', async () => {
    taken({ id: 'other' }, null);
    expect(await (await available('?handle=Cedar-Goods')).json()).toEqual({ available: false, error: 'That handle is taken.' });
  });

  test("another store's old handle is taken", async () => {
    taken(null, { storeId: 'other' });
    expect(await (await available('?handle=old-one')).json()).toEqual({ available: false, error: 'That handle is taken.' });
  });

  test('an invalid or missing handle is unavailable with the validation message', async () => {
    for (const query of ['?handle=admin', '?handle=a', '']) {
      const body = await (await available(query)).json();
      expect(body.available).toBe(false);
      expect(typeof body.error).toBe('string');
    }
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  test('with storeId the store own handle and old handles count as available', async () => {
    taken({ id: 's1' }, null);
    expect(await (await available('?handle=mine&storeId=s1')).json()).toEqual({ available: true, handle: 'mine' });
    taken(null, { storeId: 's1' });
    expect(await (await available('?handle=mine-old&storeId=s1')).json()).toEqual({ available: true, handle: 'mine-old' });
  });

  test('without storeId the own handle is taken; a foreign storeId is a 404', async () => {
    taken({ id: 's1' }, null);
    expect((await (await available('?handle=mine')).json()).available).toBe(false);
    expect((await available('?handle=mine&storeId=s-foreign')).status).toBe(404);
  });
});

describe('PATCH /api/stores/{storeId}/handle', () => {
  test('renames an owned store', async () => {
    const res = await patch('s1', { handle: 'New-Handle' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ handle: 'new-handle' });
    expect(renameHandle).toHaveBeenCalledWith('s1', 'New-Handle');
  });

  test('a foreign or unknown store is a 404 and nothing is renamed', async () => {
    expect((await patch('s-foreign', { handle: 'x-store' })).status).toBe(404);
    expect((await patch('nope', { handle: 'x-store' })).status).toBe(404);
    expect(renameHandle).not.toHaveBeenCalled();
  });

  test('passes 409 and 429 through', async () => {
    (renameHandle as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'That handle is taken.'));
    expect((await patch('s1', { handle: 'taken-one' })).status).toBe(409);
    (renameHandle as jest.Mock).mockRejectedValueOnce(new ApiError(429, 'You can change the handle 3 times in 30 days.'));
    expect((await patch('s1', { handle: 'another-one' })).status).toBe(429);
  });

  test('needs a session and a same-origin request', async () => {
    expect((await patch('s1', { handle: 'x-store' }, { origin: 'https://evil.example' })).status).toBe(403);
    mockOwner(prisma, null);
    expect((await patch('s1', { handle: 'x-store' }, { cookie: '' })).status).toBe(401);
    expect(renameHandle).not.toHaveBeenCalled();
  });
});
