import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute, ApiError, readJson } from '@/lib/auth/http';
import { requireOrigin, requireStoreOwner } from '@/lib/auth/session';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const { publicKey, name, email, message } = await readJson(request, 16384);
  if (typeof publicKey !== 'string' || !publicKey || publicKey.length > 128 || /[\u0000-\u001f\u007f]/.test(publicKey)) throw new ApiError(400, 'Public key required');
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new ApiError(400, 'Name is required');
  if (typeof message !== 'string' || !message.trim() || message.length > 10000) throw new ApiError(400, 'Message is required');
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(email)) throw new ApiError(400, 'A valid email is required');
  const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true, publishedLayout: true } });
  if (!store || store.publishedLayout === null) throw new ApiError(404, 'Contact submissions are not available');
  await prisma.contactSubmission.create({ data: { storeId: store.id, name: name.trim(), email: email.trim(), message: message.trim() } });
  return NextResponse.json({ success: true }, { status: 201 });
});

async function get(request: Request) {
  const { searchParams } = new URL(request.url);
  const publicKey = searchParams.get('publicKey');

  if (!publicKey) {
    return NextResponse.json({ error: 'Public key required' }, { status: 400 });
  }

  await requireStoreOwner(request, publicKey);

  try {
    const store = await prisma.store.findFirst({ where: { user: { publicKey } } });
    if (!store) {
      return NextResponse.json({ count: 0 });
    }
    const count = await prisma.contactSubmission.count({ where: { storeId: store.id } });
    return NextResponse.json({ count });
  } catch (error) {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const GET = apiRoute(get);
