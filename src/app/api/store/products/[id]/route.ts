import { NextResponse } from 'next/server';
import { toProductDTO } from '@/lib/productDto';
import { prisma } from '@/lib/db/prisma';
import { apiRoute, ApiError, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { assertCompareAtPair, productInput } from '@/lib/productInput';

type Context = { params: { id: string } };
export const PATCH = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  const data = productInput(await readJson(request, 16384));
  const where = { id: params.id, store: { user: { publicKey } } };
  const touchesPricePair = data.priceAmount !== undefined || data.compareAtPrice !== undefined;
  const run = async (tx: Pick<typeof prisma, 'product'>) => {
    if (touchesPricePair) {
      // Validate the resulting pair against the owner's stored values inside the same transaction.
      const current = await tx.product.findFirst({ where });
      if (!current) throw new ApiError(404, 'Product not found');
      assertCompareAtPair(data.priceAmount ?? current.priceAmount, data.compareAtPrice === undefined ? current.compareAtPrice : data.compareAtPrice);
    }
    const result = await tx.product.updateMany({ where, data });
    if (result.count !== 1) throw new ApiError(404, 'Product not found');
    const updated = await tx.product.findFirst({ where });
    if (!updated) throw new ApiError(404, 'Product not found');
    return updated;
  };
  // Serializable isolation stops two concurrent edits from jointly producing an invalid pair.
  const product = touchesPricePair
    ? await prisma.$transaction(run, { isolationLevel: 'Serializable' }).catch((error: { code?: string }) => {
        if (error?.code === 'P2034') throw new ApiError(409, 'Product was changed by another request. Try again.');
        throw error;
      })
    : await prisma.$transaction(run);
  return NextResponse.json({ product: toProductDTO(product) });
});

export const DELETE = apiRoute(async (request: Request, { params }: Context) => {
  const publicKey = await requireStoreOwner(request);
  const result = await prisma.product.deleteMany({ where: { id: params.id, store: { user: { publicKey } } } });
  if (result.count !== 1) throw new ApiError(404, 'Product not found');
  return NextResponse.json({ success: true });
});
