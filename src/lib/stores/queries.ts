import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readBillingSettings } from '@/lib/billing/settings';
import { validateHandle } from '@/lib/stores/handle';

export { storefrontPath, type StorefrontStore } from '@/lib/stores/paths';

// A Stellar account address. As a public store value it means that owner's first store.
const WALLET_PATTERN = /^G[A-Z2-7]{55}$/;
const MAX_STORE_KEY_LENGTH = 128;

export type StoreRef = { id: string; handle: string; name: string; ownerWallet: string; createdAt: Date };

export const storeRefSelect = {
  id: true, handle: true, name: true, createdAt: true, user: { select: { publicKey: true } },
} as const;

export type StoreRefRow = {
  id: string; handle: string | null; name: string | null; createdAt: Date; user: { publicKey: string };
};

// Every store has a handle once the startup backfill has run (src/instrumentation.ts), and every new store
// is created with one. Rows read by handle always have one; owner reads use ownedRef, which heals a store
// the backfill has not reached yet.
export function toStoreRef(row: StoreRefRow): StoreRef {
  if (!row.handle) throw new Error(`Store ${row.id} has no handle`);
  return { id: row.id, handle: row.handle, name: row.name ?? '', ownerWallet: row.user.publicKey, createdAt: row.createdAt };
}

// The order that defines an owner's "first store": earliest createdAt, ties by id.
export const firstStoreOrder = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

type HandleLookup = { store: StoreRef } | { redirectTo: string; store: StoreRef } | null;

async function lookupHandle(raw: string): Promise<HandleLookup> {
  const valid = validateHandle(raw);
  if (!valid.ok) return null;
  const row = await prisma.store.findUnique({ where: { handle: valid.handle }, select: storeRefSelect });
  if (row) return { store: toStoreRef(row) };
  const redirect = await prisma.storeHandleRedirect.findUnique({
    where: { handle: valid.handle }, select: { store: { select: storeRefSelect } },
  });
  if (!redirect) return null;
  const store = toStoreRef(redirect.store);
  return { redirectTo: store.handle, store };
}

// Current handle → the store; an old handle → the handle to redirect to; anything else → null.
export async function storeByHandle(handle: string): Promise<{ store: StoreRef } | { redirectTo: string } | null> {
  const found = await lookupHandle(handle);
  if (!found) return null;
  return 'redirectTo' in found ? { redirectTo: found.redirectTo } : { store: found.store };
}

// Owner reads also select userId, so a store without a handle can be healed under its owner's lock.
const ownedRefSelect = { ...storeRefSelect, userId: true } as const;

async function ownedRef(row: StoreRefRow & { userId: string }): Promise<StoreRef> {
  if (row.handle) return toStoreRef(row);
  // Imported when needed: create.ts imports this module, and a load-time cycle breaks partial module mocks.
  const { healStoreHandle } = await import('@/lib/stores/create');
  return healStoreHandle(row.userId, row.id);
}

export async function firstStoreOf(wallet: string): Promise<StoreRef | null> {
  const row = await prisma.store.findFirst({ where: { user: { publicKey: wallet } }, orderBy: firstStoreOrder, select: ownedRefSelect });
  return row ? ownedRef(row) : null;
}

export async function storesOf(wallet: string): Promise<StoreRef[]> {
  const rows = await prisma.store.findMany({ where: { user: { publicKey: wallet } }, orderBy: firstStoreOrder, select: ownedRefSelect });
  const refs: StoreRef[] = [];
  // One at a time: each heal takes the same owner lock.
  for (const row of rows) refs.push(await ownedRef(row));
  return refs;
}

// A public store value: a wallet (Stellar account format) is that owner's first store; any other string is a
// handle, and an old handle follows its redirect. Anything else, or nothing found, is null.
export async function resolveStoreKey(value: unknown): Promise<StoreRef | null> {
  if (typeof value !== 'string' || value === '' || value.length > MAX_STORE_KEY_LENGTH) return null;
  if (WALLET_PATTERN.test(value)) return firstStoreOf(value);
  return (await lookupHandle(value))?.store ?? null;
}

// Public APIs take `store=`; for one release the old `publicKey=` is read the same way. Shopper clients sent
// `store=<wallet>` before handles, so a wallet in either still means the first store. A `store` that matches
// nothing never falls back to `publicKey`.
export async function resolvePublicStore(params: URLSearchParams): Promise<StoreRef | null> {
  const store = params.get('store');
  return resolveStoreKey(store !== null ? store : params.get('publicKey'));
}

// The admin's store limit from the billing settings (seeded from MAX_STORES_PER_OWNER on first read).
export async function maxStoresPerOwner(tx?: Prisma.TransactionClient): Promise<number> {
  return (await readBillingSettings(tx)).storeLimit;
}
