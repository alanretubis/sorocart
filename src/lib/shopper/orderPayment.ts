import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { formatMoney } from '@/lib/money';
import { buildPaymentUri, payableAsset } from '@/lib/stellar/payment';
import { horizonBaseUrl, NETWORK_PASSPHRASE, paymentsEnabled, usdcIssuer } from '@/lib/stellar/paymentConfig';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { settleOrderWithTransaction } from '@/lib/stellar/verifyTransaction';
import { holdingAvailable, refreshHeldPayment } from '@/lib/escrow/held';
import { HELD_SELECT, heldView, type HeldView } from '@/lib/escrow/view';
import { refundSummary } from '@/lib/refunds/summary';
import type { RefundSummary } from '@/lib/refunds/types';

export interface OrderPaymentView {
  payable: boolean;
  receivingIssue?: 'inactive' | 'missing-usdc-trustline';
  paymentStatus: 'UNPAID' | 'PAID';
  assetCode: string;
  amount: string;
  destination: string | null;
  memo: string | null;
  network: 'testnet';
  networkPassphrase: string;
  usdcIssuer: string | null;
  paidAt: string | null;
  txHash: string | null;
  // Further payments after the order was paid (the shopper is told to ask the store for a refund).
  extraTxHashes: string[];
  refunds?: RefundSummary;
  uri: string | null;
  // Where the browser builds and sends a Freighter payment; the server's own choice, never the client's.
  horizonUrl: string | null;
  // Set when the money is held until the shopper accepts delivery. Such an order has no address or memo to pay to.
  held?: HeldView;
}

const SELECT = { id: true, heldPayment: { select: HELD_SELECT }, number: true, status: true, assetCode: true, total: true, paymentMemo: true, paymentStatus: true, paidAt: true, paidTxHash: true, paidAmount: true, extraTxHashes: true, refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] } } satisfies Prisma.OrderSelect;

// What the shopper needs to pay an order, only for the shopper who placed it. Looking at an unpaid
// order also checks the network for its payment first.
export async function getOrderPayment(accountId: string, storeId: string, number: number): Promise<OrderPaymentView | null> {
  if (!Number.isInteger(number) || number < 1) return null;
  const where = { storeId, accountId, number };
  let order = await prisma.order.findFirst({ where, select: SELECT });
  if (!order) return null;
  if (order.heldPayment) {
    if (order.heldPayment.status === 'WAITING' || order.heldPayment.status === 'HELD') {
      await refreshHeldPayment(order.id);
      order = (await prisma.order.findFirst({ where, select: SELECT })) ?? order;
    }
    return {
      payable: holdingAvailable(), paymentStatus: order.paymentStatus, assetCode: order.assetCode, amount: formatMoney(new Prisma.Decimal(order.total)),
      destination: null, memo: null, uri: null, network: 'testnet', networkPassphrase: NETWORK_PASSPHRASE, usdcIssuer: usdcIssuer(), horizonUrl: horizonBaseUrl(),
      paidAt: order.paidAt ? order.paidAt.toISOString() : null, txHash: order.paidTxHash, extraTxHashes: [], held: heldView(order.heldPayment)!,
    };
  }
  const payableNow = (o: NonNullable<typeof order>) => o.paymentStatus === 'UNPAID' && !!o.paymentMemo && payableAsset(o.assetCode) !== null && paymentsEnabled();
  if (payableNow(order)) {
    await settleStoreOrders(storeId);
    order = (await prisma.order.findFirst({ where, select: SELECT })) ?? order;
  }
  const asset = payableAsset(order.assetCode);
  const issuer = usdcIssuer();
  const payable = paymentsEnabled() && !!order.paymentMemo && asset !== null && (asset !== 'USDC' || issuer !== null);
  const total = new Prisma.Decimal(order.total);
  let destination: string | null = null;
  if (payable) {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { paymentAddress: true, user: { select: { publicKey: true } } } });
    // Null when the store has no saved address and its account no wallet yet: the order is then not payable.
    destination = store ? store.paymentAddress ?? store.user.publicKey : null;
  }
  const receiving = destination && order.paymentStatus === 'UNPAID' && order.status !== 'CANCELLED'
    ? await fetchAccountStatus(destination)
    : null;
  let receivingIssue: OrderPaymentView['receivingIssue'];
  if (receiving?.exists === false) receivingIssue = 'inactive';
  else if (asset === 'USDC' && receiving?.usdcTrustline === false) receivingIssue = 'missing-usdc-trustline';
  const ready = payable && !receivingIssue && destination !== null && asset !== null && order.paymentMemo !== null;
  return {
    payable: ready,
    ...(receivingIssue && { receivingIssue }),
    paymentStatus: order.paymentStatus,
    assetCode: order.assetCode,
    amount: formatMoney(total),
    destination: ready ? destination : null,
    memo: ready ? order.paymentMemo : null,
    network: 'testnet',
    networkPassphrase: NETWORK_PASSPHRASE,
    usdcIssuer: ready && asset === 'USDC' ? issuer : null,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    txHash: order.paidTxHash,
    extraTxHashes: order.extraTxHashes ?? [],
    refunds: refundSummary(order),
    horizonUrl: ready ? horizonBaseUrl() : null,
    uri: ready ? buildPaymentUri({ destination: destination as string, amount: formatMoney(total), memo: order.paymentMemo as string, asset: asset as 'XLM' | 'USDC', usdcIssuer: issuer }) : null,
  };
}

// The Freighter shortcut: check a reported transaction against this shopper's own order, then answer with
// the order's payment as it now stands. Null for anyone but the placing shopper.
export async function confirmOrderPayment(accountId: string, storeId: string, number: number, txHash: string): Promise<OrderPaymentView | null> {
  if (!Number.isInteger(number) || number < 1) return null;
  const order = await prisma.order.findFirst({ where: { storeId, accountId, number }, select: { id: true } });
  if (!order) return null;
  await settleOrderWithTransaction(order.id, storeId, txHash);
  return getOrderPayment(accountId, storeId, number);
}
