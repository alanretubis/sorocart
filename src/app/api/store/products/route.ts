import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { productInput } from '@/lib/productInput';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { retryUpsert } from '@/lib/db/upsertRetry';
import { toProductDTO } from '@/lib/productDto';
import { PUBLISHED_STOREFRONT_HEADER } from '@/pwa/storefront';

async function get(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
    });

    if (!store) {
      return NextResponse.json({ products: [] }, { status: 200 });
    }

    const products = await prisma.product.findMany({
      where: { storeId: store.id },
      // Creation order, so editing a product never moves it in the catalog.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const headers = store.publishedLayout != null ? { [PUBLISHED_STOREFRONT_HEADER]: '1' } : undefined;
    return NextResponse.json({ products: products.map(toProductDTO) }, { headers });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}


export const GET = apiRoute(get);

export const POST = apiRoute(async (request: Request) => {
  const body = await readJson(request, 16384);
  const publicKey = await requireStoreOwner(request, body.publicKey);
  const data = productInput(body, true);
  const user = await retryUpsert(() => prisma.user.upsert({ where: { publicKey }, update: {}, create: { publicKey } }));
  const store = await retryUpsert(() => prisma.store.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, layout: [], theme: {} } }));
  const product = await prisma.product.create({ data: { ...data, name: data.name!, priceAmount: data.priceAmount!, storeId: store.id } });
  return NextResponse.json({ product: toProductDTO(product) }, { status: 201 });
});
