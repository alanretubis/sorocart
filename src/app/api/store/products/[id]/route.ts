import { NextResponse } from 'next/server';
import { Product } from '@prisma/client';
import { ProductDTO } from '@/types/product';
import { prisma } from '@/lib/db/prisma';
import { apiRoute, ApiError, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { productInput } from '@/lib/productInput';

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


type Context = { params: { id: string } };
export const PATCH = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  const data = productInput(await readJson(request, 16384));
  const where = { id: params.id, store: { user: { publicKey } } };
  const product = await prisma.$transaction(async (tx) => {
    const result = await tx.product.updateMany({ where, data });
    if (result.count !== 1) throw new ApiError(404, 'Product not found');
    const updated = await tx.product.findFirst({ where });
    if (!updated) throw new ApiError(404, 'Product not found');
    return updated;
  });
  return NextResponse.json({ product: toDTO(product) });
});

export const DELETE = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  const result = await prisma.product.deleteMany({ where: { id: params.id, store: { user: { publicKey } } } });
  if (result.count !== 1) throw new ApiError(404, 'Product not found');
  return NextResponse.json({ success: true });
});
