import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { retryUpsert } from '@/lib/db/upsertRetry';
import { ApiError } from '@/lib/auth/http';
import { slugifyHandle, validateHandle } from '@/lib/stores/handle';
import { firstStoreOrder, maxStoresPerOwner, storeRefSelect, toStoreRef, type StoreRef } from '@/lib/stores/queries';

type Db = Prisma.TransactionClient;

const MAX_HANDLE_LENGTH = 63;
// base, base-2 … base-20, checked in one query.
const SEQUENTIAL_CANDIDATES = 20;
// Then base-xxxxx: 36^5 (about 60 million) suffixes per base, so a few tries always find a free one.
const RANDOM_SUFFIX_LENGTH = 5;
const RANDOM_CANDIDATES_PER_QUERY = 5;
const RANDOM_QUERIES = 3;
const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
// How many times an auto-generated handle is chosen again after another request inserted it first.
const HANDLE_ATTEMPTS = 3;
const RENAMES_ALLOWED = 3;
const RENAME_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const LIMIT_REACHED = 'You have reached the store limit for your account.';
const HANDLE_TAKEN = 'That handle is taken.';
const RENAME_LIMIT = 'You can change the handle 3 times in 30 days.';

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// Serializes work on one key until the transaction ends. Store.userId is not unique, so this lock is
// what keeps one first store per owner and the store cap when two requests race.
export async function lockKey(tx: Db, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

// `base` with a suffix (`-2`, `-k3x9q`); the base is cut so the result stays within 63 characters.
function withSuffix(base: string, suffix: string): string {
  return `${base.slice(0, MAX_HANDLE_LENGTH - suffix.length - 1).replace(/-+$/, '')}-${suffix}`;
}

function randomSuffix(): string {
  let suffix = '';
  for (let i = 0; i < RANDOM_SUFFIX_LENGTH; i++) suffix += SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)];
  return suffix;
}

async function firstFree(db: Db, candidates: string[], reserved: ReadonlySet<string>): Promise<string | null> {
  const batch: string[] = [];
  for (const name of candidates) {
    const valid = validateHandle(name);
    if (valid.ok && !reserved.has(valid.handle) && !batch.includes(valid.handle)) batch.push(valid.handle);
  }
  if (batch.length === 0) return null;
  const taken = await takenHandles(db, batch);
  return batch.find((handle) => !taken.has(handle)) ?? null;
}

// A handle is free when no store has it and no store keeps it as an old handle. `reserved` holds
// handles already given out in the same transaction. Tries `base`, `base-2` … `base-20` in one query, then
// `base` plus a random 5-character suffix, so a popular base (every unnamed store is `my-store`) never
// scans a long series.
export async function pickFreeHandle(db: Db, base: string, reserved: ReadonlySet<string> = new Set()): Promise<string> {
  const sequential = Array.from({ length: SEQUENTIAL_CANDIDATES }, (_, i) => (i === 0 ? base : withSuffix(base, String(i + 1))));
  const free = await firstFree(db, sequential, reserved);
  if (free) return free;
  for (let query = 0; query < RANDOM_QUERIES; query++) {
    const random = Array.from({ length: RANDOM_CANDIDATES_PER_QUERY }, () => withSuffix(base, randomSuffix()));
    const found = await firstFree(db, random, reserved);
    if (found) return found;
  }
  throw new Error(`No free handle for ${base}`);
}

async function takenHandles(db: Db, handles: string[]): Promise<Set<string>> {
  const where = { handle: { in: handles } };
  const [stores, redirects] = await Promise.all([
    db.store.findMany({ where, select: { handle: true } }),
    db.storeHandleRedirect.findMany({ where, select: { handle: true } }),
  ]);
  return new Set([...stores, ...redirects].map((row) => row.handle).filter((h): h is string => h !== null));
}

// A concurrent insert by another owner can take an auto-generated handle between the check and the
// insert; the whole transaction then runs again and picks the next free one.
async function withHandleRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= HANDLE_ATTEMPTS) throw error;
    }
  }
}

async function ensureUserId(wallet: string): Promise<string> {
  const user = await retryUpsert(() => prisma.user.upsert({ where: { publicKey: wallet }, update: {}, create: { publicKey: wallet } }));
  return user.id;
}

// Name and handle are the caller's; an omitted handle is suggested from the name. Counts toward the cap.
export async function createStore(wallet: string, input: { name: string; handle?: string }): Promise<StoreRef> {
  const name = input.name.trim();
  let explicit: string | null = null;
  if (input.handle !== undefined) {
    const valid = validateHandle(input.handle);
    if (!valid.ok) throw new ApiError(400, valid.error);
    explicit = valid.handle;
  }
  const userId = await ensureUserId(wallet);
  const create = () => prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    if (await tx.store.count({ where: { userId } }) >= await maxStoresPerOwner(tx)) throw new ApiError(409, LIMIT_REACHED);
    let handle: string;
    if (explicit) {
      if ((await takenHandles(tx, [explicit])).size > 0) throw new ApiError(409, HANDLE_TAKEN);
      handle = explicit;
    } else {
      handle = await pickFreeHandle(tx, slugifyHandle(name));
    }
    const row = await tx.store.create({ data: { userId, name, handle, layout: [], theme: {} }, select: storeRefSelect });
    return toStoreRef(row);
  });
  if (!explicit) return withHandleRetry(create);
  try {
    return await create();
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, HANDLE_TAKEN);
    throw error;
  }
}

// The columns handleNameOf reads.
export const handleNameSelect = { name: true, theme: true, navigation: true, publishedNavigation: true } as const;

type NameSource = { name: string | null; theme: unknown; navigation?: unknown; publishedNavigation?: unknown };

function textField(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' && field.trim() ? field : null;
}

// The name a handle is suggested from: theme.brandName, then the draft navigation's brand, then the published
// navigation's brand (where stores kept their name before theme.brandName), then name, then '' (which
// slugifies to 'my-store').
export function handleNameOf(store: NameSource): string {
  return textField(store.theme, 'brandName')
    ?? textField(store.navigation, 'brand')
    ?? textField(store.publishedNavigation, 'brand')
    ?? (store.name?.trim() ? store.name : '');
}

// A store from before handles whose startup backfill failed (for example, the database was not ready).
// Gives it a handle the way the backfill does; the caller holds the owner lock. Zero rows updated means a
// backfill filled it meanwhile, so the re-read returns that handle.
async function assignMissingHandle(tx: Db, store: { id: string } & NameSource): Promise<StoreRef> {
  const handle = await pickFreeHandle(tx, slugifyHandle(handleNameOf(store)));
  await tx.store.updateMany({ where: { id: store.id, handle: null }, data: { handle } });
  const row = await tx.store.findUnique({ where: { id: store.id }, select: storeRefSelect });
  if (!row) throw new Error(`Store ${store.id} disappeared`);
  return toStoreRef(row);
}

// Heals a store read without a handle (R11, as ensureFirstStore does on a save): reads that build a StoreRef
// (firstStoreOf, storesOf) call it instead of failing while the startup backfill has not run.
export async function healStoreHandle(userId: string, storeId: string): Promise<StoreRef> {
  return withHandleRetry(() => prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    const store = await tx.store.findUnique({ where: { id: storeId }, select: { ...storeRefSelect, ...handleNameSelect } });
    if (!store) throw new Error(`Store ${storeId} disappeared`);
    return store.handle ? toStoreRef(store) : assignMissingHandle(tx, store);
  }));
}

// The owner's first store, created on the owner's first save (layout, product or payment settings). Its
// handle comes from `name`, the store name in that save (blank: 'my-store').
// The owner lock makes two racing first saves end with one store. The cap is never below 1, so the
// first store always fits; it counts toward the cap for later createStore calls.
export async function ensureFirstStore(wallet: string, name = ''): Promise<StoreRef> {
  const userId = await ensureUserId(wallet);
  return withHandleRetry(() => prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    const first = await tx.store.findFirst({
      where: { userId }, orderBy: firstStoreOrder, select: { ...storeRefSelect, ...handleNameSelect },
    });
    if (first?.handle) return toStoreRef(first);
    if (first) return assignMissingHandle(tx, first);
    const handle = await pickFreeHandle(tx, slugifyHandle(name));
    const row = await tx.store.create({ data: { userId, handle, layout: [], theme: {} }, select: storeRefSelect });
    return toStoreRef(row);
  }));
}

// Ownership is the caller's check. The old handle becomes a redirect in the same transaction; renaming
// back to one of the store's own old handles takes that redirect row back. Each real rename is logged in
// Store.handleRenamedAt (last 30 days kept) and limited to 3 in that window; a no-op rename is not logged.
export async function renameHandle(storeId: string, next: string): Promise<StoreRef> {
  const valid = validateHandle(next);
  if (!valid.ok) throw new ApiError(400, valid.error);
  const handle = valid.handle;
  try {
    return await prisma.$transaction(async (tx) => {
      await lockKey(tx, storeId);
      const store = await tx.store.findUnique({ where: { id: storeId }, select: { ...storeRefSelect, handleRenamedAt: true } });
      if (!store) throw new ApiError(404, 'Store not found');
      if (store.handle === handle) return toStoreRef(store);
      // Counted from the store's own rename log, not redirect rows: renaming back deletes a redirect row.
      const now = new Date();
      const since = now.getTime() - RENAME_WINDOW_MS;
      const recent = store.handleRenamedAt.filter((at) => at.getTime() > since);
      if (recent.length >= RENAMES_ALLOWED) throw new ApiError(429, RENAME_LIMIT);
      if (await tx.store.findUnique({ where: { handle }, select: { id: true } })) throw new ApiError(409, HANDLE_TAKEN);
      const redirect = await tx.storeHandleRedirect.findUnique({ where: { handle } });
      if (redirect && redirect.storeId !== storeId) throw new ApiError(409, HANDLE_TAKEN);
      if (redirect) await tx.storeHandleRedirect.delete({ where: { handle } });
      if (store.handle) await tx.storeHandleRedirect.create({ data: { handle: store.handle, storeId } });
      const row = await tx.store.update({
        where: { id: storeId }, data: { handle, handleRenamedAt: [...recent, now] }, select: storeRefSelect,
      });
      return toStoreRef(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, HANDLE_TAKEN);
    throw error;
  }
}
