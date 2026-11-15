import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { productInput } from '@/lib/productInput';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { ProductDTO } from '@/types/product';
import { Product } from '@prisma/client';

function toDTO(product: Product): ProductDTO {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceAmount: product.priceAmount,
    priceAssetCode: product.priceAssetCode,
    imageUrl: product.imageUrl,
    inventory: product.inventory,
    lowStockThreshold: product.lowStockThreshold,
  };
}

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
    });

    return NextResponse.json({ products: products.map(toDTO) });
  } catch (error) {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}


export const GET = apiRoute(get);

export const POST = apiRoute(async (request: Request) => {
  const body = await readJson(request, 16384);
  const publicKey = await requireStoreOwner(request, body.publicKey);
  const data = productInput(body, true);
  const user = await prisma.user.upsert({ where: { publicKey }, update: {}, create: { publicKey } });
  const store = await prisma.store.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, layout: [], theme: {} } });
  const product = await prisma.product.create({ data: { ...data, name: data.name!, priceAmount: data.priceAmount!, storeId: store.id } });
  return NextResponse.json({ product: toDTO(product) }, { status: 201 });
});
