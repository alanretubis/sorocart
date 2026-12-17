// Pure and client-safe: the order list's view of an order and where it stands.
import type { HeldState } from '@/lib/escrow/view';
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
  // Where the money is, for a payment held until delivery is accepted.
  held?: HeldState | null;
}

// Where an order stands, in the shopper's words, matching the order page's progress bar.
export function orderLabel(o: { status: Status; paymentStatus: PaymentStatus; payable: boolean; refunds?: RefundSummary; held?: HeldState | null }): { label: string; filter: OrderFilter; canPay: boolean } {
  const paid = o.paymentStatus === 'PAID';
  if (o.held === 'REFUNDED') return { label: o.status === 'CANCELLED' ? 'Cancelled and refunded' : 'Refunded', filter: 'CANCELLED', canPay: false };
  if (o.held === 'SENDING_BACK') return { label: 'Refund on its way', filter: o.status === 'CANCELLED' ? 'CANCELLED' : 'IN_PROGRESS', canPay: false };
  if (o.held === 'HELD' && o.status === 'FULFILLED') return { label: 'Confirm delivery', filter: 'IN_PROGRESS', canPay: false };
  if (o.status === 'CANCELLED') return { label: paid && primaryRefund(o.refunds)?.state !== 'FULL' ? 'Cancelled — refund due' : 'Cancelled', filter: 'CANCELLED', canPay: false };
  if (o.status === 'FULFILLED') return { label: 'Fulfilled', filter: 'COMPLETED', canPay: false };
  if (paid) return { label: 'Paid, being prepared', filter: 'IN_PROGRESS', canPay: false };
  if (o.payable) return { label: 'To pay', filter: 'TO_PAY', canPay: true };
  return { label: 'Payment arranged by store', filter: 'IN_PROGRESS', canPay: false };
}
