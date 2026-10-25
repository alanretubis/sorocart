import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
      include: { user: true }
    });

    if (!store) {
      return NextResponse.json({ layout: [], theme: {} }, { status: 200 });
    }

    return NextResponse.json({ layout: store.layout, theme: store.theme });
  } catch (error) {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const body = await request.json();
  const { publicKey, layout, theme } = body;

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  try {
    // Ensure user exists
    const user = await prisma.user.upsert({
      where: { publicKey },
      update: {},
      create: { publicKey },
    });

    // Update or create store
    const store = await prisma.store.upsert({
      where: { userId: user.id },
      update: { layout, theme },
      create: {
        userId: user.id,
        layout,
        theme,
      },
    });

    return NextResponse.json({ success: true, storeId: store.id });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
