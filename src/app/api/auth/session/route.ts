import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { getOwner } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
// `publicKey` is the account's wallet, kept for clients that read it.
export const GET = apiRoute(async (request: Request) => {
  const owner = await getOwner(request);
  return NextResponse.json({
    account: owner ? { id: owner.userId, email: owner.email, wallet: owner.wallet, method: owner.method } : null,
    expiresAt: owner?.expiresAt.toISOString() ?? null,
    publicKey: owner?.wallet ?? null,
  });
});
