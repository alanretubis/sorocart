import { NextResponse } from 'next/server';
import { apiRoute } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { deleteUpload, finishUpload } from '@/lib/uploads/store';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

// The file was sent to storage: check that it arrived.
export const POST = apiRoute(async (request: Request, { params }: Context) => {
  const { userId } = await requireOwner(request);
  return NextResponse.json({ upload: await finishUpload(userId, (await params).id, new Date()) });
});

export const DELETE = apiRoute(async (request: Request, { params }: Context) => {
  const { userId } = await requireOwner(request);
  await deleteUpload(userId, (await params).id);
  return NextResponse.json({ success: true });
});
