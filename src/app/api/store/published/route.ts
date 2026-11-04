import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';
import { normalizeNavigation, normalizePages } from '@/lib/storeContent';

const EMPTY_DRAFT_MESSAGE = 'Add at least one block before publishing.';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
    });

    if (!store || store.publishedLayout === null) {
      return NextResponse.json({ layout: [], theme: {}, pages: [], navigation: null, publishedAt: null }, { status: 200 });
    }

    return NextResponse.json({
      layout: store.publishedLayout,
      theme: store.publishedTheme,
      pages: normalizePages(store.publishedPages),
      navigation: normalizeNavigation(store.publishedNavigation),
      publishedAt: store.publishedAt?.toISOString() ?? null,
    });
  } catch (error) {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const body = await request.json();
  const { publicKey } = body;

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
    });

    if (!store) {
      return NextResponse.json({ error: EMPTY_DRAFT_MESSAGE }, { status: 404 });
    }

    // There's no unpublish yet, so an empty snapshot couldn't be undone and
    // would tell shoppers the store was never set up.
    if (!Array.isArray(store.layout) || store.layout.length === 0) {
      return NextResponse.json({ error: EMPTY_DRAFT_MESSAGE }, { status: 400 });
    }

    const publishedAt = new Date();
    await prisma.store.update({
      where: { id: store.id },
      data: {
        publishedLayout: store.layout as Prisma.InputJsonValue,
        publishedTheme: store.theme as Prisma.InputJsonValue,
        publishedPages: normalizePages(store.pages) as unknown as Prisma.InputJsonValue,
        publishedNavigation:
          store.navigation === null
            ? Prisma.DbNull
            : (normalizeNavigation(store.navigation) as unknown as Prisma.InputJsonValue),
        publishedAt,
      },
    });

    return NextResponse.json({ success: true, publishedAt: publishedAt.toISOString() });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
