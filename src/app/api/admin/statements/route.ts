import { NextResponse } from 'next/server';
import { apiRoute, readJson } from '@/lib/auth/http';
import { requirePlatformAdmin } from '@/lib/platformAdmin/access';
import { changeStatement, previewStatement, readStatements } from '@/lib/platformAdmin/statements';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(async (request: Request) => {
  await requirePlatformAdmin(request);
  return NextResponse.json(await readStatements(new URL(request.url).searchParams));
});

export const POST = apiRoute(async (request: Request) => {
  const { email: actor } = await requirePlatformAdmin(request);
  const input = await readJson(request, 4096);
  return NextResponse.json(input.action === 'preview' ? await previewStatement(input) : await changeStatement(actor, input));
});
