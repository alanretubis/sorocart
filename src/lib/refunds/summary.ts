import { Prisma, type OrderRefund } from '@prisma/client';
import { formatMoney } from '@/lib/money';
import type { RefundSummary } from './types';

export function refundSummary(order: {
  paidTxHash?: string | null; paidAmount?: Prisma.Decimal | string | null; extraTxHashes?: string[];
  refunds?: OrderRefund[];
}): RefundSummary {
  const rows = order.refunds ?? [];
  const hashes = [...(order.paidTxHash ? [order.paidTxHash] : []), ...(order.extraTxHashes ?? [])];
  return {
    payments: hashes.map((hash) => {
      const records = rows.filter((r) => r.originalPaymentTxHash === hash);
      const original = records[0]?.originalAmount ?? (hash === order.paidTxHash ? order.paidAmount : null);
      const amount = original == null ? null : new Prisma.Decimal(original);
      const returned = records.reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0));
      return {
        hash, kind: hash === order.paidTxHash ? 'PRIMARY' : 'DUPLICATE',
        originalAmount: amount ? formatMoney(amount) : null,
        refunded: formatMoney(returned), remaining: amount ? formatMoney(Prisma.Decimal.max(0, amount.minus(returned))) : null,
        state: amount && returned.gte(amount) ? 'FULL' : returned.gt(0) ? 'PARTIAL' : 'NONE',
      };
    }),
    records: rows.map((r) => ({
      id: r.id, originalPaymentTxHash: r.originalPaymentTxHash, refundTxHash: r.refundTxHash,
      amount: formatMoney(r.amount), assetCode: r.assetCode, refundedAt: r.refundedAt.toISOString(),
    })),
  };
}
