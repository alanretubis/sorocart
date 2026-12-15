import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute } from '@/lib/auth/http';
import { emailSignInOffered } from '@/lib/emailSignIn';
import { resolveStoreKey } from '@/lib/stores/queries';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { shopperEmailEnabled } from '@/lib/shopper/emailDelivery';
import { storeGoogleCredentials, storeGoogleSelect } from '@/lib/shopper/storeGoogleSettings';

export const dynamic = 'force-dynamic';

// An account belongs to one store, so a session for another store reads as signed out.
export const GET = apiRoute(async (request: Request) => {
  // `store` is the handle (or, from older clients, the owner's wallet: the first store).
  const ref = await resolveStoreKey(new URL(request.url).searchParams.get('store'));
  const store = ref
    ? await prisma.store.findFirst({
      where: { id: ref.id, publishedAt: { not: null } },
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
    ...(store && emailSignInOffered() && shopperEmailEnabled() ? { emailSignInEnabled: true } : {}),
  });
});
