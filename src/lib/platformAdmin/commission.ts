import { Prisma } from '@prisma/client';
import { currentBillingPolicy } from './dashboard';

const SCALE = BigInt(10_000_000);
const BASIS_POINTS = BigInt(10_000);

export function commissionAmount(payable: Prisma.Decimal, received: Prisma.Decimal, rateBps: number) {
  const eligible = Prisma.Decimal.max(0, Prisma.Decimal.min(payable, received));
  const atoms = BigInt(eligible.toFixed(7).replace('.', ''));
  const fee = (atoms * BigInt(rateBps)) / BASIS_POINTS;
  return new Prisma.Decimal(`${fee / SCALE}.${String(fee % SCALE).padStart(7, '0')}`);
}

export async function recordCommission(
  tx: Prisma.TransactionClient,
  order: { id: string; total: Prisma.Decimal; assetCode: string },
  payment: { hash: string; amount: string; at: Date },
) {
  if (order.assetCode !== 'XLM' && order.assetCode !== 'USDC') return;
  const policy = await currentBillingPolicy(tx, payment.at);
  if (policy?.mode !== 'COMMISSION' || !policy.commissionBps) return;
  const fee = commissionAmount(order.total, new Prisma.Decimal(payment.amount), policy.commissionBps);
  await tx.merchantCommission.create({ data: {
    orderId: order.id, policyId: policy.id, rateBps: policy.commissionBps, assetCode: order.assetCode,
    paidTxHash: payment.hash, paidAt: payment.at, payable: order.total, originalFee: fee, balance: fee,
  } });
}

// Settlement and refund callers hold the order row lock, so the fee and its credits
// change in the same serialized sequence as the underlying payment evidence.
export async function recordCommissionCredit(
  tx: Prisma.TransactionClient,
  refund: { id: string; orderId: string; originalPaymentTxHash: string; originalAmount: Prisma.Decimal },
  returnedTotal: Prisma.Decimal,
) {
  const entry = await tx.merchantCommission.findUnique({ where: { orderId: refund.orderId } });
  if (!entry || entry.paidTxHash !== refund.originalPaymentTxHash) return;
  const remainingFee = commissionAmount(entry.payable, refund.originalAmount.minus(returnedTotal), entry.rateBps);
  const credit = entry.balance.minus(remainingFee);
  if (credit.lte(0)) return;
  await tx.commissionRefundCredit.create({ data: { commissionId: entry.id, refundId: refund.id, amount: credit } });
  await tx.merchantCommission.update({ where: { id: entry.id }, data: { balance: remainingFee } });
}
