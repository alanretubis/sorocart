import type { Prisma } from '@prisma/client';

// Serializes work on one key until the transaction ends. Keyed by an owner's account id, this is what keeps one first
// store per owner and the plan limits when two requests race.
export async function lockKey(tx: Prisma.TransactionClient, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
