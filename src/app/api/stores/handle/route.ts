import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { queryStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { validateHandle } from '@/lib/stores/handle';

export const dynamic = 'force-dynamic';

// Whether the signed-in owner can use a handle. With `storeId` (a store the owner has), that store's own
// current handle and old handles are available to it; otherwise they are taken like any other.
export const GET = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const own = queryStoreId(request);
  const ownId = own === undefined ? null : (await resolveOwnedStore(wallet, own)).storeId;
  const valid = validateHandle(new URL(request.url).searchParams.get('handle'));
  if (!valid.ok) return NextResponse.json({ available: false, error: valid.error });
  const { handle } = valid;
  const [store, redirect] = await Promise.all([
    prisma.store.findUnique({ where: { handle }, select: { id: true } }),
    prisma.storeHandleRedirect.findUnique({ where: { handle }, select: { storeId: true } }),
  ]);
  const takenByOther = (store !== null && store.id !== ownId) || (redirect !== null && redirect.storeId !== ownId);
  if (takenByOther) return NextResponse.json({ available: false, error: 'That handle is taken.' });
  return NextResponse.json({ available: true, handle });
});
