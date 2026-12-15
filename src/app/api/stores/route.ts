import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { nowForRequest } from '@/lib/billing/status';
import { storeLimitOf } from '@/lib/plans/limits';
import { createStore } from '@/lib/stores/create';
import { validateHandle } from '@/lib/stores/handle';
import { storesOf } from '@/lib/stores/queries';

export const dynamic = 'force-dynamic';

const MAX_NAME_LENGTH = 40;

export const GET = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const stores = (await storesOf(owner.userId)).map(({ id, handle, name }) => ({ id, handle, name }));
  const { limit, message } = await storeLimitOf(owner.userId, nowForRequest(request));
  return NextResponse.json({ stores, limit, limitMessage: message });
});

export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 4096);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) throw new ApiError(400, 'Enter a store name.');
  if (name.length > MAX_NAME_LENGTH) throw new ApiError(400, 'Store name is too long.');
  // An omitted handle is derived from the name.
  let handle: string | undefined;
  if (body.handle !== undefined && body.handle !== null) {
    const valid = validateHandle(body.handle);
    if (!valid.ok) throw new ApiError(400, valid.error);
    handle = typeof body.handle === 'string' ? body.handle : valid.handle;
  }
  const store = await createStore(owner.userId, { name, handle }, nowForRequest(request));
  return NextResponse.json({ id: store.id, handle: store.handle, name: store.name }, { status: 201 });
});
