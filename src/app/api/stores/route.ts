import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwnerSession } from '@/lib/auth/session';
import { createStore } from '@/lib/stores/create';
import { validateHandle } from '@/lib/stores/handle';
import { maxStoresPerOwner, storesOf } from '@/lib/stores/queries';

export const dynamic = 'force-dynamic';

const MAX_NAME_LENGTH = 40;

export const GET = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
  const stores = (await storesOf(wallet)).map(({ id, handle, name }) => ({ id, handle, name }));
  return NextResponse.json({ stores, limit: await maxStoresPerOwner() });
});

export const POST = apiRoute(async (request: Request) => {
  const wallet = await requireOwnerSession(request);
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
  const store = await createStore(wallet, { name, handle });
  return NextResponse.json({ id: store.id, handle: store.handle, name: store.name }, { status: 201 });
});
