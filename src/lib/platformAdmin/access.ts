import { ApiError } from '@/lib/auth/http';
import { getOwner, readCookie, requireOrigin, tokenHash, type Owner } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { ADMIN_CODE_REQUIRED } from './view';

// `codeAt` is when an emailed code last confirmed the browser making the request.
export type PlatformAdmin = Owner & { email: string; codeAt: Date };

// Admins are accounts listed in PlatformAdmin, granted by email with `npm run admin:add -- <email>`.
export async function isPlatformAdmin(userId: string): Promise<boolean> {
  if (!userId) return false;
  const admin = await prisma.platformAdmin.findUnique({ where: { userId }, select: { userId: true } });
  return Boolean(admin);
}

// Needs a Google or emailed-code session on an admin account, in a browser that account confirmed with an emailed code
// in the last 30 days (adminBrowser.ts). So a linked Google account alone never opens the admin area, and a wallet
// session never does. Audit rows name the admin's email.
export async function requirePlatformAdmin(request: Request): Promise<PlatformAdmin> {
  if (request.method !== 'GET') requireOrigin(request);
  const owner = await getOwner(request);
  if (!owner) throw new ApiError(401, 'Sign in to continue.');
  if ((owner.method !== 'EMAIL' && owner.method !== 'GOOGLE') || !owner.email || !(await isPlatformAdmin(owner.userId))) {
    throw new ApiError(403, 'This account does not have platform admin access.');
  }
  const token = readCookie(request, 'admin-browser');
  const browser = token && await prisma.adminBrowser.findFirst({
    where: { tokenHash: tokenHash(token), userId: owner.userId, expiresAt: { gt: new Date() } }, select: { confirmedAt: true },
  });
  if (!browser) throw new ApiError(403, 'Enter an emailed code to confirm this browser.', ADMIN_CODE_REQUIRED);
  return { userId: owner.userId, wallet: owner.wallet, email: owner.email, method: owner.method, codeAt: browser.confirmedAt };
}
