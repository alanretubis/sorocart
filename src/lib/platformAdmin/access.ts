import { ApiError } from '@/lib/auth/http';
import { getOwner, requireOrigin, type Owner } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

export type PlatformAdmin = Owner & { email: string };

// Admins are accounts listed in PlatformAdmin, granted by email with `npm run admin:add -- <email>`.
export async function isPlatformAdmin(userId: string): Promise<boolean> {
  if (!userId) return false;
  const admin = await prisma.platformAdmin.findUnique({ where: { userId }, select: { userId: true } });
  return Boolean(admin);
}

// Only a session started by an emailed code counts. A Google or wallet sign-in on an admin account is never
// admin, so a linked Google account or wallet cannot open the admin area. Audit rows name the admin's email.
export async function requirePlatformAdmin(request: Request): Promise<PlatformAdmin> {
  if (request.method !== 'GET') requireOrigin(request);
  const owner = await getOwner(request);
  if (!owner) throw new ApiError(401, 'Sign in to continue.');
  if (owner.method !== 'EMAIL' || !owner.email || !(await isPlatformAdmin(owner.userId))) {
    throw new ApiError(403, 'This account does not have platform admin access.');
  }
  return { userId: owner.userId, wallet: owner.wallet, email: owner.email, method: owner.method };
}
