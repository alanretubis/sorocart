import { ApiError } from '@/lib/auth/http';
import { readCookie, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { SIGN_IN_AGAIN } from './view';

const RECENT_MS = 15 * 60 * 1000;

// Money leaves a managed wallet without a wallet app asking its owner, so a session left open somewhere is not enough:
// the sign-in has to be from the last 15 minutes. Call it after requireOwner.
export async function requireRecentSignIn(request: Request, now: Date): Promise<void> {
  const token = readCookie(request, 'session');
  const session = token && await prisma.ownerSession.findUnique({ where: { tokenHash: tokenHash(token) }, select: { createdAt: true } });
  if (!session || now.getTime() - session.createdAt.getTime() > RECENT_MS) {
    throw new ApiError(403, 'To protect your money, sign in again before you withdraw.', SIGN_IN_AGAIN);
  }
}
