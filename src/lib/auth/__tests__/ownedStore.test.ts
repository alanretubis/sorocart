/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { requireWallet } from '@/lib/auth/requireWallet';
import { resolveOwnedStore, resolveStoreIfAny } from '@/lib/auth/session';
import type { Owner } from '@/lib/auth/ownerSession';
import { mockStoreTable } from './testStores';

jest.mock('@/lib/db/prisma', () => ({ prisma: { store: { findFirst: jest.fn() } } }));
jest.mock('@/lib/stores/create', () => ({ ensureFirstStore: jest.fn() }));

const owner = (over: Partial<Owner> = {}): Owner => ({ userId: 'OWNER', wallet: 'OWNER', email: null, method: 'WALLET', ...over });
const emailOnly = owner({ userId: 'OWNER', wallet: null, email: 'owner@example.com', method: 'EMAIL' });

beforeEach(() => {
  jest.resetAllMocks();
  mockStoreTable(prisma.store.findFirst as jest.Mock);
});

describe('resolveOwnedStore', () => {
  test('a store of another account is 404 Store not found.', async () => {
    await expect(resolveOwnedStore(owner(), 's-foreign')).rejects.toEqual(new ApiError(404, 'Store not found.'));
    expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 's-foreign', userId: 'OWNER' } }));
  });

  test('a store of the account is found by account, whatever the wallet', async () => {
    await expect(resolveOwnedStore(emailOnly, 's2')).resolves.toEqual({ owner: emailOnly, storeId: 's2' });
  });

  test('without a storeId it is the account\'s first store, or 404 when the account has none', async () => {
    await expect(resolveOwnedStore(emailOnly, undefined)).resolves.toEqual({ owner: emailOnly, storeId: 's1' });
    await expect(resolveOwnedStore(owner({ userId: 'NOBODY' }), undefined)).rejects.toEqual(new ApiError(404, 'Store not found.'));
  });

  test('a store the wallet owns under another account is still not found', async () => {
    // The wallet FOREIGN is only a label here: ownership is the session account, never a wallet.
    await expect(resolveStoreIfAny(owner({ userId: 'OWNER', wallet: 'FOREIGN' }), 's-foreign')).rejects.toEqual(new ApiError(404, 'Store not found.'));
  });
});

describe('requireWallet', () => {
  test('returns the account wallet', () => {
    expect(requireWallet(owner())).toBe('OWNER');
  });

  test('without a wallet answers 409 wallet_required with the given or default copy', async () => {
    const route = (error?: string) => apiRoute(async () => { requireWallet(emailOnly, error); return new Response('ok'); });
    const custom = await route('Connect a wallet to publish.')();
    expect(custom.status).toBe(409);
    expect(await custom.json()).toEqual({ error: 'Connect a wallet to publish.', code: 'wallet_required' });
    const fallback = await route()();
    expect(await fallback.json()).toEqual({ error: 'Connect a wallet to continue.', code: 'wallet_required' });
  });

  test('an ApiError without a code keeps the body to { error }', async () => {
    const response = await apiRoute(async () => { throw new ApiError(404, 'Store not found.'); })();
    expect(await response.json()).toEqual({ error: 'Store not found.' });
  });
});
