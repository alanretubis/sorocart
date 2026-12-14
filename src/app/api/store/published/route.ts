import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireWallet } from '@/lib/auth/requireWallet';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveStoreIfAny } from '@/lib/auth/session';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';
import { normalizeNavigation, normalizePages } from '@/lib/storeContent';
import { resolvePublicStore } from '@/lib/stores/queries';
import { PUBLISHED_STOREFRONT_HEADER } from '@/pwa/storefront';

const EMPTY_DRAFT_MESSAGE = 'Add at least one block before publishing.';

// The owner's read of one of their stores' published snapshot (`?storeId=`): the builder's publish status.
// Signed in, that store only, never cached.
async function ownerGet(request: Request, rawStoreId: string) {
  const { storeId } = await ownedStoreIfAny(request, rawStoreId);
  const store = storeId === null ? null : await prisma.store.findUnique({ where: { id: storeId } });
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!store || store.publishedLayout === null) {
    return NextResponse.json({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null }, { headers });
  }
  return NextResponse.json({
    layout: store.publishedLayout,
    theme: store.publishedTheme,
    pages: normalizePages(store.publishedPages),
    navigation: normalizeNavigation(store.publishedNavigation),
    publishedAt: store.publishedAt?.toISOString() ?? null,
  }, { headers });
}

async function get(request: Request) {
  const ownerStoreId = queryStoreId(request);
  if (ownerStoreId !== undefined) return ownerGet(request, ownerStoreId);
  const { searchParams } = new URL(request.url);
  // The storefront reads `store={handle}`; the old `publicKey={wallet}` still reads the first store.
  if (!searchParams.get('store') && !searchParams.get('publicKey')) {
    return NextResponse.json({ error: 'Store required' }, { status: 400 });
  }

  try {
    const ref = await resolvePublicStore(searchParams);
    const store = ref ? await prisma.store.findUnique({ where: { id: ref.id } }) : null;

    if (!store || store.publishedLayout === null) {
      return NextResponse.json({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null }, { status: 200 });
    }

    return NextResponse.json({
      layout: store.publishedLayout,
      theme: store.publishedTheme,
      pages: normalizePages(store.publishedPages),
      navigation: normalizeNavigation(store.publishedNavigation),
      publishedAt: store.publishedAt?.toISOString() ?? null,
    }, { headers: { [PUBLISHED_STOREFRONT_HEADER]: '1' } });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function post(request: Request) {
  const owner = await requireOwner(request);
  const body = await readJson(request, 8192);
  const storeId = await resolveStoreIfAny(owner, bodyStoreId(request, body));
  // An account with no store yet gets the same answer as before stores were explicit.
  if (storeId === null) return NextResponse.json({ error: EMPTY_DRAFT_MESSAGE }, { status: 404 });

  try {
    const store = await prisma.store.findUnique({ where: { id: storeId } });

    if (!store) {
      return NextResponse.json({ error: EMPTY_DRAFT_MESSAGE }, { status: 404 });
    }

    // There's no unpublish yet, so an empty snapshot couldn't be undone and
    // would tell shoppers the store was never set up.
    if (!Array.isArray(store.layout) || store.layout.length === 0) {
      return NextResponse.json({ error: EMPTY_DRAFT_MESSAGE }, { status: 400 });
    }

    // Payments to the store go to the account's wallet unless it has its own address, so a published
    // store always has a wallet behind it (409 wallet_required otherwise).
    requireWallet(owner, 'Connect a wallet to publish.');

    const navigation = normalizeNavigation(store.navigation);
    const publishedAt = new Date();
    await prisma.store.update({
      where: { id: store.id },
      data: {
        publishedLayout: store.layout as Prisma.InputJsonValue,
        publishedTheme: store.theme as Prisma.InputJsonValue,
        publishedPages: normalizePages(store.pages) as unknown as Prisma.InputJsonValue,
        publishedNavigation: navigation ? (navigation as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        publishedAt,
      },
    });

    return NextResponse.json({ success: true, publishedAt: publishedAt.toISOString() });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const GET = apiRoute(get);

export const POST = apiRoute(post);
