import { randomToken, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

// How long an emailed code keeps a browser confirmed for an admin.
export const ADMIN_BROWSER_SECONDS = 30 * 24 * 60 * 60;

// Called once an emailed code is accepted. For a platform admin, confirms the browser for 30 days and returns the
// token for its `admin-browser` cookie; null for any other account. `priorToken` is the browser's old cookie, which
// stops working. The token opens nothing by itself: admin routes also need a session on the same account.
export async function confirmAdminBrowser(userId: string, priorToken: string | null): Promise<string | null> {
  const admin = await prisma.platformAdmin.findUnique({ where: { userId }, select: { userId: true } });
  if (!admin) return null;
  const confirmedAt = new Date();
  const token = randomToken();
  await prisma.adminBrowser.deleteMany({
    where: { OR: [{ expiresAt: { lte: confirmedAt } }, ...(priorToken ? [{ tokenHash: tokenHash(priorToken) }] : [])] },
  });
  await prisma.adminBrowser.create({
    data: { tokenHash: tokenHash(token), userId, confirmedAt, expiresAt: new Date(confirmedAt.getTime() + ADMIN_BROWSER_SECONDS * 1000) },
  });
  return token;
}
