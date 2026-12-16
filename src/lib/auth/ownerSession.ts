import type { OwnerSignInMethod, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { isUniqueViolation } from '@/lib/db/uniqueViolation';
import { randomToken, SESSION_SECONDS, tokenHash } from './session';

// The signed-in owner account. `wallet` and `email` are the account's, not the sign-in's: an account that
// signed in with Google still has its wallet here if one is linked.
export type Owner = { userId: string; wallet: string | null; email: string | null; method: OwnerSignInMethod };

// Stores only the token's hash; the token itself goes to the browser cookie.
export async function createOwnerSession(
  userId: string, method: OwnerSignInMethod, db: Pick<Prisma.TransactionClient, 'ownerSession'> = prisma,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await db.ownerSession.create({ data: { tokenHash: tokenHash(token), userId, method, expiresAt } });
  return { token, expiresAt };
}

// The account that has this wallet, or a new wallet-only account. Two first sign-ins with one wallet at
// the same moment both get the one account: the loser of the insert reads the winner's row. Call it
// outside a transaction, since the failed insert would abort one.
export async function accountForWallet(publicKey: string, db: Pick<Prisma.TransactionClient, 'user'> = prisma): Promise<{ id: string }> {
  const found = await db.user.findUnique({ where: { publicKey }, select: { id: true } });
  if (found) return found;
  try {
    return await db.user.create({ data: { publicKey }, select: { id: true } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await db.user.findUnique({ where: { publicKey }, select: { id: true } });
    if (!raced) throw error;
    return raced;
  }
}
