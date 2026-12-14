import { ApiError } from '@/lib/auth/http';
import { getOwner, requireOrigin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

let legacyWarned = false;

// Transition release only: PLATFORM_ADMIN_WALLETS is still honoured; the next release removes it.
function isLegacyAdmin(wallet: string): boolean {
  const legacy = (process.env.PLATFORM_ADMIN_WALLETS ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
  if (!wallet || !legacy.includes(wallet)) return false;
  if (!legacyWarned) {
    legacyWarned = true;
    console.warn('PLATFORM_ADMIN_WALLETS is deprecated and will be removed in the next release. Add each admin wallet to the database with `npm run admin:add -- G…`.');
  }
  return true;
}

export async function isPlatformAdmin(wallet: string): Promise<boolean> {
  if (!wallet) return false;
  const admin = await prisma.platformAdmin.findUnique({ where: { wallet }, select: { wallet: true } });
  if (admin) return true;
  return isLegacyAdmin(wallet);
}

export async function requirePlatformAdmin(request: Request): Promise<string> {
  if (request.method !== 'GET') requireOrigin(request);
  // Admins are still listed by wallet until they move to email (Task 6). Only a session signed with that
  // wallet counts: an email or Google sign-in on an account linked to an admin wallet is never admin.
  const owner = await getOwner(request);
  if (!owner) throw new ApiError(401, 'Verify your wallet to continue.');
  if (owner.method !== 'WALLET' || !owner.wallet || !(await isPlatformAdmin(owner.wallet))) throw new ApiError(403, 'This wallet does not have platform admin access.');
  return owner.wallet;
}
