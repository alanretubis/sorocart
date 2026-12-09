/** @jest-environment node */
import { Prisma, type OrderRefund } from '@prisma/client';
import { refundSummary } from '../summary';
import { outstandingDuplicates, refundLabels } from '../types';

const record = (hash: string, amount: string, original = '20') => ({
  id: hash + amount, originalPaymentTxHash: hash, amount: new Prisma.Decimal(amount), originalAmount: new Prisma.Decimal(original),
  refundTxHash: amount, assetCode: 'XLM', refundedAt: new Date('2026-11-23'),
} as OrderRefund);
test('partial and full amounts accumulate exactly against each payment, including an overpayment', () => {
  const order = { paidTxHash: 'primary', paidAmount: '20', extraTxHashes: ['extra'], refunds: [record('primary', '0.0000001'), record('extra', '21', '21')] };
  const view = refundSummary(order);
  expect(view.payments[0]).toMatchObject({ refunded: '0.0000001', remaining: '19.9999999', state: 'PARTIAL' });
  expect(view.payments[1]).toMatchObject({ refunded: '21.00', remaining: '0.00', state: 'FULL' });
  expect(refundLabels(view)).toEqual(['Partially refunded', 'Duplicate payment refunded']);
  expect(outstandingDuplicates(['extra'], view)).toEqual([]);
  const full = refundSummary({ ...order, refunds: [...order.refunds, record('primary', '19.9999999')] });
  expect(full.payments[0].state).toBe('FULL');
});
test('a duplicate has no invented amount until evidence exists', () => {
  const view = refundSummary({ paidTxHash: 'p', paidAmount: '20', extraTxHashes: ['e'] });
  expect(view.payments[1]).toMatchObject({ originalAmount: null, remaining: null, state: 'NONE' });
  expect(outstandingDuplicates(['e'], view)).toEqual(['e']);
  expect(refundLabels(view)).toEqual([]);
});
