import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { apiRoute } from '@/lib/auth/http';
import { readCookie, requireOrigin, setAuthCookie, tokenHash } from '@/lib/auth/session';

export const POST = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const token = readCookie(request, 'session');
  if (token) await prisma.walletSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
  const response = NextResponse.json({ success: true });
  setAuthCookie(response, 'session', '', 0);
  setAuthCookie(response, 'challenge', '', 0);
  return response;
});
