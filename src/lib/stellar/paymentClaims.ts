import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { recordCommission } from '@/lib/platformAdmin/commission';

export const MAX_EXTRA_PAYMENTS = 10;
// All payment/refund mutations acquire this BEFORE any order lock. Stable hash => same lock across processes.
export async function lockPaymentHash(tx: Prisma.TransactionClient, hash: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${hash}, 0))`;
}
export function incomingHashUsed(tx: Prisma.TransactionClient, hash: string) {
  return tx.order.findFirst({ where: { OR: [{ paidTxHash: hash }, { extraTxHashes: { has: hash } }] }, select: { id: true } });
}

// Shared by settle-on-read and the wallet shortcut. No ledger fetch while a database lock is held.
export async function recordIncomingPayment(input: {
  orderId: string; storeId: string; hash: string; amount: string; at: Date; allowExtra: boolean;
  // Held money may still go back, so its commission is recorded when the store is paid.
  held?: boolean;
}): Promise<'settled' | 'extra' | false> {
  return prisma.$transaction(async (tx) => {
    await lockPaymentHash(tx, input.hash);
    if (await tx.orderRefund.findUnique({ where: { refundTxHash: input.hash }, select: { id: true } }) || await incomingHashUsed(tx, input.hash)) return false;
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE`;
    const row = await tx.order.findFirst({
      where: { id: input.orderId, storeId: input.storeId },
      select: { id: true, total: true, assetCode: true, paymentStatus: true, paidTxHash: true, extraTxHashes: true },
    });
    if (!row) return false;
    if (row.paidTxHash === input.hash || row.extraTxHashes?.includes(input.hash)) return false;
    if (row.paymentStatus === 'UNPAID') {
      const changed = await tx.order.updateMany({ where: { id: input.orderId, storeId: input.storeId, paymentStatus: 'UNPAID' }, data: {
        paymentStatus: 'PAID', paidAt: input.at, paidTxHash: input.hash, paidAmount: new Prisma.Decimal(input.amount),
      } });
      if (changed.count !== 1) return false;
      if (!input.held) await recordCommission(tx, row, input);
      return 'settled';
    }
    if (!input.allowExtra || row.extraTxHashes.length >= MAX_EXTRA_PAYMENTS) return false;
    const changed = await tx.order.updateMany({ where: { id: input.orderId, storeId: input.storeId, paymentStatus: 'PAID', NOT: { extraTxHashes: { has: input.hash } } }, data: { extraTxHashes: { push: input.hash } } });
    return changed.count === 1 ? 'extra' : false;
  });
}
