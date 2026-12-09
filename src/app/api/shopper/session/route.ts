import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute } from '@/lib/auth/http';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { shopperEmailEnabled } from '@/lib/shopper/emailDelivery';
import { storeGoogleCredentials, storeGoogleSelect } from '@/lib/shopper/storeGoogleSettings';

export const dynamic = 'force-dynamic';

// An account belongs to one store, so a session for another store reads as signed out.
export const GET = apiRoute(async (request: Request) => {
  const publicKey = new URL(request.url).searchParams.get('store');
  const store = publicKey && publicKey.length <= 128
    ? await prisma.store.findFirst({
      where: { user: { publicKey }, publishedAt: { not: null } },
      select: { id: true, googleSignIn: { select: storeGoogleSelect } },
    })
    : null;
  const session = store ? await getShopperSession(request) : null;
  const account = session && store?.id === session.account.storeId
    ? { name: session.account.name, email: session.account.email }
    : null;
  return NextResponse.json({
    account,
    googleSignInEnabled: Boolean(store && storeGoogleCredentials(store.id, store.googleSignIn)),
    ...(store && shopperEmailEnabled() ? { emailSignInEnabled: true } : {}),
  });
});
