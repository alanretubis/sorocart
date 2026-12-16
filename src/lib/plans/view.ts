import type { Plan, PlanKey } from '@/lib/plans/catalog';
import type { AccountStatus, AccountUsage } from '@/lib/plans/status';

// What the owner's Plan panel shows (GET /api/account/plan).
export interface PlanView {
  required: boolean;
  status: AccountStatus;
  // The plan whose limits apply, null when none do.
  plan: PlanKey | null;
  until: string | null;
  paidPlan: PlanKey | null;
  nextPlan: PlanKey | null;
  // When the running paid plan can be renewed.
  renewFrom: string | null;
  canTrial: boolean;
  trialDays: number;
  canPay: boolean;
  suspendedReason: string | null;
  plans: Plan[];
  usage: AccountUsage;
  invoices: Array<{ id: string; planName: string; priceCents: number; paidAt: string; periodStart: string; periodEnd: string; txHash: string }>;
}

// What the owner's wallet needs to pay an invoice. Every value is the server's.
export interface PlanPayment {
  invoiceId: string;
  planName: string;
  amount: string;
  memo: string;
  destination: string;
  usdcIssuer: string;
  networkPassphrase: string;
  horizonUrl: string;
}
