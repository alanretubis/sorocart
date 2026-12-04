import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute } from '@/lib/auth/http';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { shopperEmailEnabled } from '@/lib/shopper/emailDelivery';

export const dynamic = 'force-dynamic';

// An account belongs to one store, so a session for another store reads as signed out.
export const GET = apiRoute(async (request: Request) => {
  const publicKey = new URL(request.url).searchParams.get('store');
  const session = publicKey && publicKey.length <= 128 ? await getShopperSession(request) : null;
  const methods = shopperEmailEnabled() ? { emailSignInEnabled: true } : {};
  const signedOut = () => NextResponse.json({ account: null, ...methods });
  if (!session || !publicKey) return signedOut();
  const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });
  if (!store || store.id !== session.account.storeId) return signedOut();
  return NextResponse.json({ account: { name: session.account.name, email: session.account.email }, ...methods });
});
