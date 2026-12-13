import { NextResponse } from 'next/server';
import { toProductDTO } from '@/lib/productDto';
import { prisma } from '@/lib/db/prisma';
import { apiRoute, ApiError, readJson, readOptionalJson } from '@/lib/auth/http';
import { bodyStoreId, requireOwnerSession, resolveOwnedStore } from '@/lib/auth/session';
import { assertCompareAtPair, productInput } from '@/lib/productInput';

type Context = { params: Promise<{ id: string }> };
export const PATCH = apiRoute(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const wallet = await requireOwnerSession(request);
  const body = await readJson(request, 16384);
  const { storeId } = await resolveOwnedStore(wallet, bodyStoreId(request, body));
  const data = productInput(body);
  const where = { id, storeId };
  const touchesPricePair = data.priceAmount !== undefined || data.compareAtPrice !== undefined;
  const run = async (tx: Pick<typeof prisma, 'product' | '$queryRaw'>) => {
    if (touchesPricePair) {
      // Row lock, scoped to the owner's verified store so another wallet cannot hold it: a concurrent edit of
      // this product waits here, so both see a consistent pair. A foreign id locks nothing.
      await tx.$queryRaw`SELECT p.id FROM "Product" p WHERE p.id = ${id} AND p."storeId" = ${storeId} FOR UPDATE OF p`;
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
  const product = await prisma.$transaction(run);
  return NextResponse.json({ product: toProductDTO(product) });
});

export const DELETE = apiRoute(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const wallet = await requireOwnerSession(request);
  const { storeId } = await resolveOwnedStore(wallet, bodyStoreId(request, await readOptionalJson(request)));
  const result = await prisma.product.deleteMany({ where: { id, storeId } });
  if (result.count !== 1) throw new ApiError(404, 'Product not found');
  return NextResponse.json({ success: true });
});
