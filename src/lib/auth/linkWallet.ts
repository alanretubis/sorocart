import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from './http';

const ACCOUNT_HAS_WALLET = 'This account already has a wallet.';
const WALLET_TAKEN = 'This wallet is linked to another SoroCart account. Sign in with it instead.';
const ATTEMPTS = 3;

// A concurrent request changed what this transaction read (P2034) or inserted the same wallet first (P2002).
function isConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2034' || error.code === 'P2002');
}

// Adds a proven wallet to the signed-in account, in one serializable transaction. A wallet held by an empty
// account (wallet only: no stores, email or Google) moves here and that account is deleted with its sessions;
// a wallet held by any other account is refused, as is a second wallet. A transaction that loses a race is
// retried, so the loser reads the winner's change and gets its 409.
export async function linkWallet(userId: string, publicKey: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$transaction(async (tx) => {
        const account = await tx.user.findUnique({ where: { id: userId }, select: { publicKey: true } });
        if (!account) throw new ApiError(401, 'Sign in to continue.');
        if (account.publicKey === publicKey) return;
        if (account.publicKey) throw new ApiError(409, ACCOUNT_HAS_WALLET);
        const holder = await tx.user.findUnique({
          where: { publicKey },
          select: { id: true, email: true, googleSub: true, _count: { select: { stores: true } } },
        });
        if (holder) {
          if (holder.email !== null || holder.googleSub !== null || holder._count.stores > 0) throw new ApiError(409, WALLET_TAKEN);
          // OwnerSession rows cascade.
          await tx.user.delete({ where: { id: holder.id } });
        }
        await tx.user.update({ where: { id: userId }, data: { publicKey } });
      }, { isolationLevel: 'Serializable' });
      return;
    } catch (error) {
      if (!isConflict(error)) throw error;
      if (attempt >= ATTEMPTS) throw new ApiError(409, WALLET_TAKEN);
    }
  }
}
