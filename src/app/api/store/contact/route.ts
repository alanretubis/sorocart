import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = await request.json();
  const { publicKey, name, email, message } = body;

  if (!publicKey || typeof publicKey !== 'string') {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  if (!name || typeof name !== 'string' || name.trim() === '') {
    return NextResponse.json({ error: 'Name is required' }, { status: 400 });
  }

  if (!message || typeof message !== 'string' || message.trim() === '') {
    return NextResponse.json({ error: 'Message is required' }, { status: 400 });
  }

  if (!email || typeof email !== 'string' || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json({ error: 'A valid email is required' }, { status: 400 });
  }

  try {
    // Ensure user exists
    const user = await prisma.user.upsert({
      where: { publicKey },
      update: {},
      create: { publicKey },
    });

    // Ensure store exists
    const store = await prisma.store.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        layout: [],
        theme: {},
      },
    });

    await prisma.contactSubmission.create({
      data: {
        storeId: store.id,
        name,
        email,
        message,
      },
    });

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error('Persistence error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
