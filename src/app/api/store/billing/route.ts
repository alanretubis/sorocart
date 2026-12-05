import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { enrollMerchant, readMerchantBilling } from '@/lib/platformAdmin/merchant';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  return NextResponse.json(await readMerchantBilling(publicKey));
});

export const POST = apiRoute(async (request: Request) => {
  const publicKey = await requireStoreOwner(request);
  const input = await readJson(request, 1024);
  if (input.ownerWallet !== publicKey) throw new ApiError(403, 'This store belongs to another wallet.');
  return NextResponse.json(await enrollMerchant(publicKey, input), { status: 201 });
});
