import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { getOwner } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

export const dynamic = 'force-dynamic';
// `publicKey` is the account's wallet, kept for clients that read it. `google` says whether Google is connected
// to the account (the account settings offer to connect it otherwise); the Google identity itself is never sent.
export const GET = apiRoute(async (request: Request) => {
  const owner = await getOwner(request);
  const google = owner ? (await prisma.user.findUnique({ where: { id: owner.userId }, select: { googleSub: true } }))?.googleSub != null : false;
  return NextResponse.json({
    account: owner ? { id: owner.userId, email: owner.email, wallet: owner.wallet, method: owner.method, google } : null,
    expiresAt: owner?.expiresAt.toISOString() ?? null,
    publicKey: owner?.wallet ?? null,
  });
});
