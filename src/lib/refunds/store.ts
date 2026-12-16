import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { ownerOrderNumber } from '@/lib/issues/routeHelpers';
import { formatMoney } from '@/lib/money';
import { originalRefundTransfer, verifyRefundTransfer, type RefundTransfer } from '@/lib/stellar/refundEvidence';
import { incomingHashUsed, lockPaymentHash } from '@/lib/stellar/paymentClaims';
import { paymentsEnabled } from '@/lib/stellar/paymentConfig';
import { recordCommissionCredit } from '@/lib/platformAdmin/commission';
import { parseRefundAmount, parseRefundHash } from './parse';
import { refundSummary } from './summary';
import type { RefundDetails } from './types';

const include = { refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] } } satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof include }>;
// `storeId` is a store the caller has verified the signed-in account owns.
type Key = { storeId: string; number: number };
// Recording also names the account's wallet, kept as who recorded the refund.
type RecordKey = Key & { wallet: string };
const conflict = () => new ApiError(409, 'The payment or refund record has changed. Reload the order and check the existing transaction.');

async function owned(key: Key, db: Prisma.TransactionClient = prisma): Promise<Row> {
  ownerOrderNumber(String(key.number));
  const order = await db.order.findFirst({ where: { number: key.number, storeId: key.storeId }, include });
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}
function eligible(row: Row, hash: string) {
  if (!paymentsEnabled() || row.paymentStatus !== 'PAID' || !row.paymentMemo || ![row.paidTxHash, ...row.extraTxHashes].includes(hash)) throw conflict();
}
const THROTTLE_MS = 5_000;
const CLAIM_WAIT_MS = 6_000;
const CLAIM_RETRY_MS = 250;
// Shares the store's Horizon throttle with settleStoreOrders, which shoppers' open order pages claim every few
// seconds. The owner's check therefore waits for the next free slot instead of losing to that polling.
async function claimCheck(storeId: string) {
  const deadline = Date.now() + CLAIM_WAIT_MS;
  for (;;) {
    const now = Date.now();
    const claim = await prisma.store.updateMany({
      where: { id: storeId, OR: [{ lastPaymentCheckAt: null }, { lastPaymentCheckAt: { lt: new Date(now - THROTTLE_MS) } }] },
      data: { lastPaymentCheckAt: new Date(now) },
    });
    if (claim.count === 1) return;
    if (now >= deadline) throw new ApiError(429, 'Please wait five seconds before checking the transaction again.');
    await new Promise((resolve) => setTimeout(resolve, CLAIM_RETRY_MS));
  }
}
function details(order: Row, original: RefundTransfer): RefundDetails {
  const refunded = order.refunds.filter((r) => r.originalPaymentOperationId === original.operationId)
    .reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0));
  return {
    originalPaymentTxHash: original.hash, originalAmount: formatMoney(original.amount), refunded: formatMoney(refunded),
    remaining: formatMoney(Prisma.Decimal.max(0, original.amount.minus(refunded))),
    assetCode: original.assetCode, assetIssuer: original.assetIssuer, fromAddress: original.to, toAddress: original.from, memo: original.memo,
  };
}
export async function readOwnerRefunds(key: Key) {
  return refundSummary(await owned(key));
}
export async function prepareOwnerRefund(key: Key, input: unknown): Promise<RefundDetails> {
  const row = await owned(key);
  const hash = parseRefundHash(input);
  eligible(row, hash);
  await claimCheck(row.storeId);
  const original = await originalRefundTransfer(row, hash);
  // A concurrent refund may have been recorded while Horizon was answering.
  const fresh = await owned(key); eligible(fresh, hash);
  return details(fresh, original);
}

export async function recordOwnerRefund(key: RecordKey, input: { originalPaymentTxHash: unknown; amount: unknown; txHash: unknown }) {
  const row = await owned(key);
  const originalHash = parseRefundHash(input.originalPaymentTxHash);
  const hash = parseRefundHash(input.txHash);
  const amount = parseRefundAmount(input.amount);
  eligible(row, originalHash);
  const existing = await prisma.orderRefund.findUnique({ where: { refundTxHash: hash } });
  if (existing) {
    if (existing.orderId !== row.id || existing.originalPaymentTxHash !== originalHash || !existing.amount.eq(amount)) throw conflict();
    return { created: false, refunds: refundSummary(await owned(key)) };
  }
  await claimCheck(row.storeId);
  const original = await originalRefundTransfer(row, originalHash);
  const refund = await verifyRefundTransfer(original, hash, amount);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockPaymentHash(tx, hash);
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${row.id} FOR UPDATE`;
      const fresh = await owned(key, tx); eligible(fresh, originalHash);
      const duplicate = await tx.orderRefund.findUnique({ where: { refundTxHash: hash } });
      if (duplicate) {
        if (duplicate.orderId !== fresh.id || duplicate.originalPaymentTxHash !== originalHash || !duplicate.amount.eq(amount)) throw conflict();
        return { created: false, refunds: refundSummary(fresh) };
      }
      if (await incomingHashUsed(tx, hash)) throw conflict();
      const prior = fresh.refunds.filter((r) => r.originalPaymentOperationId === original.operationId);
      if (prior.some((r) => r.originalPaymentTxHash !== originalHash || !r.originalAmount.eq(original.amount))) throw conflict();
      const returned = prior.reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0));
      if (returned.plus(amount).gt(original.amount)) throw new ApiError(409, 'This refund exceeds the remaining amount of the original payment.');
      const record = await tx.orderRefund.create({ data: {
        orderId: fresh.id, originalPaymentTxHash: originalHash, originalPaymentOperationId: original.operationId,
        originalAmount: original.amount, refundTxHash: hash, refundOperationId: refund.operationId, amount,
        assetCode: original.assetCode, assetIssuer: original.assetIssuer, fromAddress: refund.from, toAddress: refund.to,
        memo: refund.memo, refundedAt: refund.at, recordedByPublicKey: key.wallet,
      } });
      if (fresh.paidTxHash === originalHash) await recordCommissionCredit(tx, record, returned.plus(amount));
      return { created: true, refunds: refundSummary({ ...fresh, refunds: [...fresh.refunds, record] }) };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw conflict();
    throw error;
  }
}
