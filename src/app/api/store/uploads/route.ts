import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveStoreIfAny } from '@/lib/auth/session';
import { nowForRequest } from '@/lib/billing/status';
import { r2Config } from '@/lib/uploads/r2';
import { listUploads, startUpload } from '@/lib/uploads/store';

export const dynamic = 'force-dynamic';

// The store's pictures, and whether uploads are set up on this deployment.
export const GET = apiRoute(async (request: Request) => {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  return NextResponse.json({ enabled: r2Config() !== null, uploads: storeId === null ? [] : await listUploads(storeId) });
});

// { storeId, name, contentType, size } → a short-lived link the browser sends the file to.
export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 1024);
  const storeId = await resolveStoreIfAny(owner, bodyStoreId(request, body));
  if (storeId === null) throw new ApiError(404, 'Save your store first, then add pictures.');
  return NextResponse.json(await startUpload(owner.userId, storeId, body, nowForRequest(request)), { status: 201 });
});
