// Client-safe refund views. Amounts remain decimal strings throughout the API.
export interface RefundRecordView {
  id: string;
  originalPaymentTxHash: string;
  refundTxHash: string;
  amount: string;
  assetCode: string;
  refundedAt: string;
}
export interface RefundPaymentView {
  hash: string;
  kind: 'PRIMARY' | 'DUPLICATE';
  originalAmount: string | null;
  refunded: string;
  remaining: string | null;
  state: 'NONE' | 'PARTIAL' | 'FULL';
}
export interface RefundSummary {
  payments: RefundPaymentView[];
  records: RefundRecordView[];
}
export interface RefundDetails {
  originalPaymentTxHash: string;
  originalAmount: string;
  refunded: string;
  remaining: string;
  assetCode: string;
  assetIssuer: string | null;
  fromAddress: string;
  toAddress: string;
  memo: string;
}
// One name per payment everywhere: an order has one purchase payment, and duplicates are told apart by hash.
export const paymentLabel = (p: { kind: RefundPaymentView['kind']; hash: string }): string =>
  p.kind === 'PRIMARY' ? 'Purchase payment' : `Duplicate payment ${p.hash.slice(0, 8)}`;
// Names an outstanding duplicate, with what is left to return once part of it has been.
export function duplicateLabel(hash: string, assetCode: string, summary?: RefundSummary): string {
  const payment = summary?.payments.find((p) => p.hash === hash);
  const label = paymentLabel({ kind: 'DUPLICATE', hash });
  return payment?.state === 'PARTIAL' && payment.remaining ? `${label}: ${payment.remaining} ${assetCode} remaining` : label;
}
export function refundLabels(summary?: RefundSummary): string[] {
  const primary = summary?.payments.find((p) => p.kind === 'PRIMARY');
  const extras = summary?.payments.filter((p) => p.kind === 'DUPLICATE') ?? [];
  return [
    ...(primary?.state === 'FULL' ? ['Purchase payment refunded'] : primary?.state === 'PARTIAL' ? ['Partially refunded'] : []),
    ...(extras.some((p) => p.state === 'FULL') ? ['Duplicate payment refunded'] : []),
    ...(extras.some((p) => p.state === 'PARTIAL') ? ['Duplicate payment partially refunded'] : []),
  ];
}
export function outstandingDuplicates(hashes: string[], summary?: RefundSummary): string[] {
  return hashes.filter((hash) => !summary?.payments.some((p) => p.hash === hash && p.state === 'FULL'));
}
export const primaryRefund = (summary?: RefundSummary) => summary?.payments.find((p) => p.kind === 'PRIMARY');
