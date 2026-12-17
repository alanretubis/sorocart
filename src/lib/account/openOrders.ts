import type { OrderRefund, Prisma } from '@prisma/client';
import { outstandingDuplicates, primaryRefund } from '@/lib/refunds/types';
import { refundSummary } from '@/lib/refunds/summary';

type OrderFacts = {
  status: string; paymentStatus: string; paidTxHash: string | null; paidAmount: Prisma.Decimal | string | null;
  extraTxHashes: string[]; refunds: OrderRefund[];
};

// Whether the store still owes the shopper money: a paid order it cancelled, or a second payment, not fully returned.
export function refundDue(order: OrderFacts): boolean {
  const summary = refundSummary(order);
  const cancelledPaid = order.status === 'CANCELLED' && order.paymentStatus === 'PAID' && primaryRefund(summary)?.state !== 'FULL';
  return cancelledPaid || outstandingDuplicates(order.extraTxHashes, summary).length > 0;
}

export interface OpenWork { pending: number; refunds: number; issues: number; held?: number }

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// What stops an owner from deleting the account, in words, or null when nothing does.
export function openWorkMessage({ pending, refunds, issues, held = 0 }: OpenWork): string | null {
  const parts = [
    ...(pending ? [count(pending, 'pending order', 'pending orders')] : []),
    ...(refunds ? [count(refunds, 'refund still owed', 'refunds still owed')] : []),
    ...(held ? [count(held, 'payment still held', 'payments still held')] : []),
    ...(issues ? [count(issues, 'open order problem', 'open order problems')] : []),
  ];
  if (parts.length === 0) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `Your stores have ${list}. Finish these first, then delete your account.`;
}
