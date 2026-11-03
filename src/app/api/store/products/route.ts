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

export async function GET(request: Request) {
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

export async function POST(request: Request) {
  const body = await request.json();
  const { publicKey, name, description, priceAmount, priceAssetCode, imageUrl, inventory, lowStockThreshold } = body;

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return NextResponse.json({ error: 'Name is required' }, { status: 400 });
  }

  if (!(typeof priceAmount === 'number' && Number.isFinite(priceAmount) && priceAmount > 0)) {
    return NextResponse.json({ error: 'priceAmount must be a positive number' }, { status: 400 });
  }

  // null/omitted falls back to the default of 0 below; anything else must be a
  // non-negative integer so it can't reach Prisma's Int column and 500.
  if (inventory !== undefined && inventory !== null) {
    if (!(typeof inventory === 'number' && Number.isInteger(inventory) && inventory >= 0)) {
      return NextResponse.json({ error: 'inventory must be a non-negative integer' }, { status: 400 });
    }
  }

  // null/omitted falls back to the default of 5 below; anything else must be a
  // non-negative integer so it can't reach Prisma's Int column and 500.
  if (lowStockThreshold !== undefined && lowStockThreshold !== null) {
    if (!(typeof lowStockThreshold === 'number' && Number.isInteger(lowStockThreshold) && lowStockThreshold >= 0)) {
      return NextResponse.json({ error: 'lowStockThreshold must be a non-negative integer' }, { status: 400 });
    }
  }

  try {
    // Ensure user exists
    const user = await prisma.user.upsert({
      where: { publicKey },
      update: {},
      create: { publicKey },
    });

    // Ensure store exists
    const store = await prisma.store.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        layout: [],
        theme: {},
      },
    });

    const product = await prisma.product.create({
      data: {
        storeId: store.id,
        name,
        description: description ?? null,
        priceAmount,
        priceAssetCode: priceAssetCode ?? 'XLM',
        imageUrl: imageUrl ?? null,
        inventory: inventory ?? 0,
        lowStockThreshold: lowStockThreshold ?? 5,
      },
    });

    return NextResponse.json({ product: toDTO(product) }, { status: 201 });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
