import { apiRoute, readJson } from '@/lib/auth/http';
import { requireStoreOwner } from '@/lib/auth/session';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { retryUpsert } from '@/lib/db/upsertRetry';
import { normalizeNavigation, normalizePages, validateContent, validateStorefrontSettings } from '@/lib/storeContent';

async function get(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  await requireStoreOwner(request, publicKey);

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
      include: { user: true }
    });

    if (!store) {
      return NextResponse.json({ layout: [], theme: {}, pages: [], navigation: null }, { status: 200 });
    }

    return NextResponse.json({
      layout: store.layout,
      theme: store.theme,
      pages: normalizePages(store.pages),
      navigation: normalizeNavigation(store.navigation),
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function post(request: Request) {
  const body = await readJson(request);
  const { publicKey, theme } = body;

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  await requireStoreOwner(request, publicKey);

  const content = validateContent({ layout: body.layout, pages: body.pages, navigation: body.navigation });
  if (!content.ok) {
    return NextResponse.json({ error: content.error }, { status: 400 });
  }
  const settingsError = validateStorefrontSettings(theme);
  if (settingsError) return NextResponse.json({ error: settingsError }, { status: 400 });
  const layout = content.layout as unknown as Prisma.InputJsonValue;
  // Omitted fields stay out of the payload so a layout-only save keeps the stored values.
  const extra: { pages?: Prisma.InputJsonValue; navigation?: Prisma.InputJsonValue | typeof Prisma.DbNull } = {};
  if (content.pages !== undefined) extra.pages = content.pages as unknown as Prisma.InputJsonValue;
  if (content.navigation !== undefined) {
    extra.navigation =
      content.navigation === null ? Prisma.DbNull : (content.navigation as unknown as Prisma.InputJsonValue);
  }

  try {
    // Ensure user exists
    const user = await retryUpsert(() => prisma.user.upsert({
      where: { publicKey: publicKey as string },
      update: {},
      create: { publicKey: publicKey as string },
    }));

    // Update or create store
    const store = await retryUpsert(() => prisma.store.upsert({
      where: { userId: user.id },
      update: { layout, theme: theme as Prisma.InputJsonValue, ...extra },
      create: {
        userId: user.id,
        layout,
        theme: theme as Prisma.InputJsonValue,
        ...extra,
      },
    }));

    return NextResponse.json({ success: true, storeId: store.id });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const GET = apiRoute(get);

export const POST = apiRoute(post);
