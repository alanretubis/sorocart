import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { formatMoney } from '@/lib/money';
import { buildPaymentUri, payableAsset } from '@/lib/stellar/payment';
import { NETWORK_PASSPHRASE, paymentsEnabled, usdcIssuer } from '@/lib/stellar/paymentConfig';
import { settleStoreOrders } from '@/lib/stellar/settle';

export interface OrderPaymentView {
  payable: boolean;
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
  uri: string | null;
}

const SELECT = { number: true, assetCode: true, total: true, paymentMemo: true, paymentStatus: true, paidAt: true, paidTxHash: true } as const;

// What the shopper needs to pay an order, only for the shopper who placed it. Looking at an unpaid
// order also checks the network for its payment first.
export async function getOrderPayment(accountId: string, storeId: string, number: number): Promise<OrderPaymentView | null> {
  if (!Number.isInteger(number) || number < 1) return null;
  const where = { storeId, accountId, number };
  let order = await prisma.order.findFirst({ where, select: SELECT });
  if (!order) return null;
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
    destination = store ? store.paymentAddress ?? store.user.publicKey : null;
  }
  const ready = payable && destination !== null && asset !== null && order.paymentMemo !== null;
  return {
    payable: ready,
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
    uri: ready ? buildPaymentUri({ destination: destination as string, amount: formatMoney(total), memo: order.paymentMemo as string, asset: asset as 'XLM' | 'USDC', usdcIssuer: issuer }) : null,
  };
}
