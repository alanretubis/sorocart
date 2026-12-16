import { apiRoute, readJson } from '@/lib/auth/http';
import { bodyStoreId, ownedStoreIfAny, queryStoreId, requireOwner, resolveStoreOrFirst } from '@/lib/auth/session';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { normalizeNavigation, normalizePages, validateContent, validateStorefrontSettings } from '@/lib/storeContent';
import { storeBrand } from '@/lib/themePresets';
import { setLogError } from '@/lib/log';

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

async function get(request: Request) {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));

  try {
    // An account with no store yet reads an empty draft.
    const store = storeId === null ? null : await prisma.store.findUnique({ where: { id: storeId } });

    if (!store) {
      return NextResponse.json({ layout: [], theme: {}, pages: [], navigation: null }, { status: 200 });
    }

    return NextResponse.json({
      layout: store.layout,
      theme: store.theme,
      pages: normalizePages(store.pages),
      navigation: normalizeNavigation(store.navigation),
    });
  } catch (error) {
    setLogError(error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

async function post(request: Request) {
  const owner = await requireOwner(request);
  const body = await readJson(request);
  const { theme } = body;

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

  // Checked after the content so an invalid save never creates the owner's first store. A created first
  // store's handle comes from the store name in this save.
  const storeName = storeBrand(record(theme), record(body.navigation));
  const { storeId } = await resolveStoreOrFirst(owner, bodyStoreId(request, body), storeName);

  try {
    const store = await prisma.store.update({
      where: { id: storeId },
      data: { layout, theme: theme as Prisma.InputJsonValue, ...extra },
    });

    return NextResponse.json({ success: true, storeId: store.id });
  } catch (error) {
    setLogError(error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const GET = apiRoute(get);

export const POST = apiRoute(post);
