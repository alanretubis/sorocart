import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { listOwnerOrders } from '@/lib/ownerOrders';

export const dynamic = 'force-dynamic';

// The orders of the store that belongs to the wallet signed in on this request, and no other.
export const GET = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json(await listOwnerOrders(publicKey));
});
