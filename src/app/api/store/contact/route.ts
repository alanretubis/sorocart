import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute, ApiError, readJson } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId, requireOrigin } from '@/lib/auth/session';
import { resolveStoreKey } from '@/lib/stores/queries';
import { enforceLimit } from '@/lib/rateLimit';
import { setLogError } from '@/lib/log';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  await enforceLimit(request, 'contact');
  const { store: storeKey, publicKey, name, email, message } = await readJson(request, 16384);
  // `store` is the storefront's handle; the old `publicKey` (a wallet: its first store) still works.
  const key = storeKey ?? publicKey;
  if (typeof key !== 'string' || !key || key.length > 128 || /[\u0000-\u001f\u007f]/.test(key)) throw new ApiError(400, 'Store required');
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new ApiError(400, 'Name is required');
  if (typeof message !== 'string' || !message.trim() || message.length > 10000) throw new ApiError(400, 'Message is required');
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(email)) throw new ApiError(400, 'A valid email is required');
  const ref = await resolveStoreKey(key);
  const store = ref ? await prisma.store.findUnique({ where: { id: ref.id }, select: { id: true, publishedLayout: true } }) : null;
  if (!store || store.publishedLayout === null) throw new ApiError(404, 'Contact submissions are not available');
  await prisma.contactSubmission.create({ data: { storeId: store.id, name: name.trim(), email: email.trim(), message: message.trim() } });
  return NextResponse.json({ success: true }, { status: 201 });
});

async function get(request: Request) {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  if (storeId === null) return NextResponse.json({ count: 0 });

  try {
    const count = await prisma.contactSubmission.count({ where: { storeId } });
    return NextResponse.json({ count });
  } catch (error) {
    setLogError(error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export const GET = apiRoute(get);
