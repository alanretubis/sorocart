import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner, resolveOwnedStore } from '@/lib/auth/session';
import { renameHandle } from '@/lib/stores/create';

export const dynamic = 'force-dynamic';

export const PATCH = apiRoute(async (request: Request, { params }: { params: Promise<{ storeId: string }> }) => {
  const owner = await requireOwner(request);
  const { storeId } = await params;
  await resolveOwnedStore(owner, storeId);
  const body = await readJson(request, 1024);
  const store = await renameHandle(storeId, typeof body.handle === 'string' ? body.handle : '');
  return NextResponse.json({ handle: store.handle });
});
