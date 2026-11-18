import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { parseDiscountInput } from '@/lib/discounts/rules';
import { createDiscount, listDiscounts } from '@/lib/discounts/store';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json({ discounts: await listDiscounts(publicKey) });
});

export const POST = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  const terms = parseDiscountInput(await readJson(request, 4096));
  return NextResponse.json({ discount: await createDiscount(publicKey, terms) }, { status: 201 });
});
