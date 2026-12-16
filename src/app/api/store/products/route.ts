import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveStoreOrFirst } from '@/lib/auth/session';
import { productInput } from '@/lib/productInput';
import { NextResponse } from 'next/server';
import { lockKey } from '@/lib/db/lockKey';
import { prisma } from '@/lib/db/prisma';
import { assertPlanRoom } from '@/lib/plans/limits';
import { toProductDTO } from '@/lib/productDto';
import { resolvePublicStore } from '@/lib/stores/queries';
import { PUBLISHED_STOREFRONT_HEADER, STORE_UNAVAILABLE_HEADER } from '@/pwa/storefront';
import { storeAvailable } from '@/lib/billing/availability';
import { nowForRequest } from '@/lib/billing/status';
import { setLogError } from '@/lib/log';

// The owner's read of one of their stores (`?storeId=`): signed in, that store only, never cached.
async function ownerGet(request: Request, rawStoreId: string) {
  const { storeId } = await ownedStoreIfAny(request, rawStoreId);
  const products = storeId === null ? [] : await prisma.product.findMany({
    where: { storeId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return NextResponse.json({ products: products.map(toProductDTO) }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function get(request: Request) {
  const ownerStoreId = queryStoreId(request);
  if (ownerStoreId !== undefined) return ownerGet(request, ownerStoreId);
  const { searchParams } = new URL(request.url);
  // The storefront reads `store={handle}`; the old `publicKey={wallet}` still reads the first store.
  if (!searchParams.get('store') && !searchParams.get('publicKey')) {
    return NextResponse.json({ error: 'Store required' }, { status: 400 });
  }

  try {
    const ref = await resolvePublicStore(searchParams);
    const store = ref ? await prisma.store.findUnique({ where: { id: ref.id }, select: { id: true, publishedLayout: true } }) : null;

    if (!store) {
      return NextResponse.json({ products: [] }, { status: 200 });
    }

    // One check for the store, not one per product. An unavailable store lists nothing and is never saved.
    if (!(await storeAvailable(store.id, nowForRequest(request)))) {
      return NextResponse.json({ products: [], available: false }, {
        headers: { 'Cache-Control': 'private, no-store', [STORE_UNAVAILABLE_HEADER]: '1' },
      });
    }

    const products = await prisma.product.findMany({
      where: { storeId: store.id },
      // Creation order, so editing a product never moves it in the catalog.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const headers = store.publishedLayout != null ? { [PUBLISHED_STOREFRONT_HEADER]: '1' } : undefined;
    return NextResponse.json({ products: products.map(toProductDTO) }, { headers });
  } catch (error) {
    setLogError(error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}


export const GET = apiRoute(get);

export const POST = apiRoute(async (request: Request) => {
  const owner = await requireOwner(request);
  const body = await readJson(request, 16384);
  const data = productInput(body, true);
  // Checked after the input so an invalid product never creates the owner's first store.
  const { storeId } = await resolveStoreOrFirst(owner, bodyStoreId(request, body));
  const product = await prisma.$transaction(async (tx) => {
    await lockKey(tx, owner.userId);
    await assertPlanRoom(tx, owner.userId, 'products', nowForRequest(request));
    return tx.product.create({ data: { ...data, name: data.name!, priceAmount: data.priceAmount!, storeId } });
  });
  return NextResponse.json({ product: toProductDTO(product) }, { status: 201 });
});
