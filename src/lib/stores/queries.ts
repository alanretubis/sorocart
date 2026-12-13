import { prisma } from '@/lib/db/prisma';
import { validateHandle } from '@/lib/stores/handle';

export type StoreRef = { id: string; handle: string; name: string; ownerWallet: string; createdAt: Date };

export const storeRefSelect = {
  id: true, handle: true, name: true, createdAt: true, user: { select: { publicKey: true } },
} as const;

export type StoreRefRow = {
  id: string; handle: string | null; name: string | null; createdAt: Date; user: { publicKey: string };
};

// Every store has a handle once the startup backfill has run (src/instrumentation.ts), and every new store
// is created with one, so a missing handle is a broken invariant rather than a state to show.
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

export async function firstStoreOf(wallet: string): Promise<StoreRef | null> {
  const row = await prisma.store.findFirst({ where: { user: { publicKey: wallet } }, orderBy: firstStoreOrder, select: storeRefSelect });
  return row ? toStoreRef(row) : null;
}

export async function storesOf(wallet: string): Promise<StoreRef[]> {
  const rows = await prisma.store.findMany({ where: { user: { publicKey: wallet } }, orderBy: firstStoreOrder, select: storeRefSelect });
  return rows.map(toStoreRef);
}

// Public APIs take `store={handle}`; for one release the old `publicKey` still resolves to the first store.
// An old handle follows its redirect. A `store` that matches nothing never falls back to `publicKey`.
export async function resolvePublicStore(params: URLSearchParams): Promise<StoreRef | null> {
  const handle = params.get('store');
  if (handle !== null) return (await lookupHandle(handle))?.store ?? null;
  const publicKey = params.get('publicKey');
  return publicKey ? firstStoreOf(publicKey) : null;
}

// Server setting until the admin setting replaces it. Unset, malformed or below 1 means 1.
export function maxStoresPerOwner(): number {
  const raw = process.env.MAX_STORES_PER_OWNER?.trim() ?? '';
  if (!/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}
