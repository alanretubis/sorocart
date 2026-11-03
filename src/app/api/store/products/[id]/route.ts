import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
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

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const body = await request.json();
  const { name, description, priceAmount, priceAssetCode, imageUrl, inventory, lowStockThreshold } = body;

  if (priceAmount !== undefined) {
    if (!(typeof priceAmount === 'number' && Number.isFinite(priceAmount) && priceAmount > 0)) {
      return NextResponse.json({ error: 'priceAmount must be a positive number' }, { status: 400 });
    }
  }

  if (inventory !== undefined) {
    if (!(typeof inventory === 'number' && Number.isInteger(inventory) && inventory >= 0)) {
      return NextResponse.json({ error: 'inventory must be a non-negative integer' }, { status: 400 });
    }
  }

  if (lowStockThreshold !== undefined) {
    if (!(typeof lowStockThreshold === 'number' && Number.isInteger(lowStockThreshold) && lowStockThreshold >= 0)) {
      return NextResponse.json({ error: 'lowStockThreshold must be a non-negative integer' }, { status: 400 });
    }
  }

  const data: Prisma.ProductUpdateInput = {};
  if (name !== undefined) data.name = name;
  if (description !== undefined) data.description = description;
  if (priceAmount !== undefined) data.priceAmount = priceAmount;
  if (priceAssetCode !== undefined) data.priceAssetCode = priceAssetCode;
  if (imageUrl !== undefined) data.imageUrl = imageUrl;
  if (inventory !== undefined) data.inventory = inventory;
  if (lowStockThreshold !== undefined) data.lowStockThreshold = lowStockThreshold;

  try {
    const product = await prisma.product.update({
      where: { id: params.id },
      data,
    });

    return NextResponse.json({ product: toDTO(product) });
  } catch (error) {
    if (isNotFoundError(error)) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await prisma.product.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (isNotFoundError(error)) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
