import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { lockKey } from '@/lib/db/lockKey';
import { ApiError } from '@/lib/auth/http';
import { assertStorageRoom } from '@/lib/plans/limits';
import { deleteObject, headObject, presign, r2Config, type R2Config } from './r2';
import { MAX_UPLOAD_BYTES, SIZE_MESSAGE, TYPE_MESSAGE, UPLOAD_TYPES, isUploadType, type UploadView } from './rules';

const LINK_SECONDS = 5 * 60;
// After this, an upload that was never confirmed is given up. Longer than the link, so a running upload is not cut off.
const ABANDONED_MS = 60 * 60 * 1000;
const CLEAN_AT_ONCE = 20;
const NOT_FOUND = 'Picture not found.';

const config = (): R2Config => {
  const found = r2Config();
  if (!found) throw new ApiError(503, 'Picture uploads are not set up yet.');
  return found;
};
const view = (c: R2Config, row: { id: string; name: string; key: string; size: number }): UploadView => ({ id: row.id, name: row.name, url: `${c.publicUrl}/${row.key}`, size: row.size });

// Allows one upload: the file is counted at once, and the link works only for this type and exact size.
export async function startUpload(userId: string, storeId: string, input: Record<string, unknown>, now: Date): Promise<{ id: string; uploadUrl: string; contentType: string }> {
  const c = config();
  const { contentType, size } = input;
  if (!isUploadType(contentType)) throw new ApiError(400, TYPE_MESSAGE);
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES) throw new ApiError(400, SIZE_MESSAGE);
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : '';
  // Also files left by deleted accounts, whose store is gone or kept only as a record.
  await cleanUploads({ OR: [{ storeId }, { storeId: null }, { store: { deletedAt: { not: null } } }] }, now);
  const row = await prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    // Again under the lock: the account may have been deleted since the session was read.
    if (!await tx.store.findFirst({ where: { id: storeId, userId, deletedAt: null }, select: { id: true } })) throw new ApiError(404, 'Store not found.');
    await assertStorageRoom(tx, userId, size, now);
    return tx.storeUpload.create({ data: { storeId, key: `stores/${storeId}/${randomUUID()}.${UPLOAD_TYPES[contentType]}`, name: name || 'Picture', contentType, size, createdAt: now } });
  });
  const uploadUrl = presign(c, { method: 'PUT', key: row.key, seconds: LINK_SECONDS, now, headers: { 'content-type': contentType, 'content-length': String(size) } });
  return { id: row.id, uploadUrl, contentType };
}

const owned = async (userId: string, id: string) => {
  const row = await prisma.storeUpload.findFirst({ where: { id, deletedAt: null, store: { userId } } });
  if (!row) throw new ApiError(404, NOT_FOUND);
  return row;
};

// The browser says the file is up. Storage is asked, and only a file of the promised size and type is accepted.
export async function finishUpload(userId: string, id: string, now: Date): Promise<UploadView> {
  const c = config();
  const row = await owned(userId, id);
  if (row.storedAt) return view(c, row);
  const object = await headObject(c, row.key);
  if (!object) throw new ApiError(409, 'The picture did not arrive. Please try again.');
  if (object.size !== row.size || object.contentType !== row.contentType) {
    await removeUploads({ id });
    throw new ApiError(409, 'The picture that arrived is not the one you chose. Please try again.');
  }
  const { count } = await prisma.storeUpload.updateMany({ where: { id, deletedAt: null }, data: { storedAt: now } });
  if (count !== 1) throw new ApiError(404, NOT_FOUND);
  return view(c, row);
}

export async function listUploads(storeId: string): Promise<UploadView[]> {
  const c = r2Config();
  if (!c) return [];
  const rows = await prisma.storeUpload.findMany({ where: { storeId, storedAt: { not: null }, deletedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return rows.map((row) => view(c, row));
}

export async function deleteUpload(userId: string, id: string): Promise<void> {
  await removeUploads({ id: (await owned(userId, id)).id });
}

// Marked first, so a file that storage fails to delete now is tried again by a later cleanUploads.
async function removeUploads(where: Prisma.StoreUploadWhereInput): Promise<void> {
  await prisma.storeUpload.updateMany({ where: { ...where, deletedAt: null }, data: { deletedAt: new Date() } });
  await deleteMarked(where);
}

async function deleteMarked(where: Prisma.StoreUploadWhereInput): Promise<void> {
  const c = r2Config();
  if (!c) return;
  for (;;) {
    const rows = await prisma.storeUpload.findMany({ where: { ...where, deletedAt: { not: null } }, take: CLEAN_AT_ONCE, select: { id: true, key: true } });
    const gone = (await Promise.all(rows.map(({ id, key }) => deleteObject(c, key).then(() => id, () => null)))).filter((id) => id !== null);
    await prisma.storeUpload.deleteMany({ where: { id: { in: gone } } });
    // Stops when everything is gone, or when storage is failing.
    if (rows.length < CLEAN_AT_ONCE || gone.length < rows.length) return;
  }
}

// Gives up uploads that never finished and retries deletions that failed.
export async function cleanUploads(where: Prisma.StoreUploadWhereInput, now: Date): Promise<void> {
  await prisma.storeUpload.updateMany({ where: { ...where, storedAt: null, deletedAt: null, createdAt: { lt: new Date(now.getTime() - ABANDONED_MS) } }, data: { deletedAt: now } });
  await deleteMarked(where);
}

// For account deletion: marks every file inside the caller's transaction and returns the rows to delete after it commits.
export async function markStoreUploads(tx: Prisma.TransactionClient, storeIds: string[], now: Date): Promise<string[]> {
  const where = { storeId: { in: storeIds } };
  await tx.storeUpload.updateMany({ where: { ...where, deletedAt: null }, data: { deletedAt: now } });
  return (await tx.storeUpload.findMany({ where, select: { id: true } })).map((row) => row.id);
}
export const deleteMarkedUploads = (ids: string[]): Promise<void> => deleteMarked({ id: { in: ids } });
