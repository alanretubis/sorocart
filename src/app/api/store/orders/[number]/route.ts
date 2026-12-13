import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { changeOrderStatus } from '@/lib/ownerOrders';

export const dynamic = 'force-dynamic';

// Only `action` is read from the body; a status or total sent with it has no effect.
export const PATCH = apiRoute(async (request: Request, { params }: { params: Promise<{ number: string }> }) => {
  const { number: orderNumberParam } = await params;
  const wallet = await requireOwnerSession(request);
  const body = await readJson(request, 1024);
  const { storeId } = await resolveOwnedStore(wallet, bodyStoreId(request, body));
  const number = /^[0-9]{1,10}$/.test(orderNumberParam) ? Number(orderNumberParam) : 0;
  if (number < 1 || number > 2_147_483_647) throw new ApiError(404, 'Order not found');
  if (body.action !== 'fulfill' && body.action !== 'cancel') throw new ApiError(400, 'Choose fulfill or cancel.');
  return NextResponse.json({ order: await changeOrderStatus(storeId, number, body.action) });
});
