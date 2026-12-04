import { prisma } from '@/lib/db/prisma';
import { randomToken, readCookie, tokenHash } from '@/lib/auth/session';

export const SHOPPER_SESSION_SECONDS = 30 * 24 * 60 * 60;

export async function createShopperSession(accountId: string, db: Pick<typeof prisma, 'shopperSession'> = prisma): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SHOPPER_SESSION_SECONDS * 1000);
  await db.shopperSession.create({ data: { tokenHash: tokenHash(token), accountId, expiresAt } });
  return { token, expiresAt };
}

// Expired rows are unusable at once, before any cleanup removes them.
export async function getShopperSession(request: Request) {
  const token = readCookie(request, 'shopper');
  if (!token) return null;
  const row = await prisma.shopperSession.findFirst({
    where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } },
    include: { account: { select: { id: true, storeId: true, email: true, name: true } } },
  });
  return row ? { accountId: row.accountId, account: row.account } : null;
}

export async function deleteShopperSession(request: Request): Promise<void> {
  const token = readCookie(request, 'shopper');
  if (token) await prisma.shopperSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
}
