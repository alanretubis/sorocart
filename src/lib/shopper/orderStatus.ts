// Pure and client-safe: the order list's view of an order and where it stands.
import { primaryRefund, type RefundSummary } from '@/lib/refunds/types';

export type OrderFilter = 'TO_PAY' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
type Status = 'PENDING' | 'FULFILLED' | 'CANCELLED';
type PaymentStatus = 'UNPAID' | 'PAID';

export interface OrderSummary {
  number: number;
  createdAt: string;
  status: Status;
  paymentStatus: PaymentStatus;
  payable: boolean;
  assetCode: string;
  total: string;
  items: { name: string; quantity: number }[];
  paidTwice: boolean;
  // From the order's newest issue: "Issue open", "Issue · new reply", "Issue · awaiting your answer", or null.
  issueBadge: string | null;
  refunds?: RefundSummary;
}

// Where an order stands, in the shopper's words, matching the order page's progress bar.
export function orderLabel(o: { status: Status; paymentStatus: PaymentStatus; payable: boolean; refunds?: RefundSummary }): { label: string; filter: OrderFilter; canPay: boolean } {
  const paid = o.paymentStatus === 'PAID';
  if (o.status === 'CANCELLED') return { label: paid && primaryRefund(o.refunds)?.state !== 'FULL' ? 'Cancelled — refund due' : 'Cancelled', filter: 'CANCELLED', canPay: false };
  if (o.status === 'FULFILLED') return { label: 'Fulfilled', filter: 'COMPLETED', canPay: false };
  if (paid) return { label: 'Paid, being prepared', filter: 'IN_PROGRESS', canPay: false };
  if (o.payable) return { label: 'To pay', filter: 'TO_PAY', canPay: true };
  return { label: 'Payment arranged by store', filter: 'IN_PROGRESS', canPay: false };
}
