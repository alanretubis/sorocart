import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';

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
      return NextResponse.json({ layout: [], theme: {}, publishedAt: null }, { status: 200 });
    }

    return NextResponse.json({
      layout: store.publishedLayout,
      theme: store.publishedTheme,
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
      return NextResponse.json({ error: 'Nothing to publish yet' }, { status: 404 });
    }

    const publishedAt = new Date();
    await prisma.store.update({
      where: { id: store.id },
      data: {
        publishedLayout: store.layout as Prisma.InputJsonValue,
        publishedTheme: store.theme as Prisma.InputJsonValue,
        publishedAt,
      },
    });

    return NextResponse.json({ success: true, publishedAt: publishedAt.toISOString() });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
