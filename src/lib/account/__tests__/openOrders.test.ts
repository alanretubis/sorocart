import { Prisma, type OrderRefund } from '@prisma/client';
import { openWorkMessage, refundDue } from '@/lib/account/openOrders';

const order = { status: 'CANCELLED', paymentStatus: 'PAID', paidTxHash: 'a', paidAmount: '5', extraTxHashes: [] as string[], refunds: [] as OrderRefund[] };
const refund = (hash: string, amount: string) => ({ id: `${hash}${amount}`, originalPaymentTxHash: hash, originalAmount: new Prisma.Decimal(5), amount: new Prisma.Decimal(amount), refundedAt: new Date(0) }) as unknown as OrderRefund;

test('a cancelled paid order is owed until it is fully refunded', () => {
  expect(refundDue(order)).toBe(true);
  expect(refundDue({ ...order, refunds: [refund('a', '2')] })).toBe(true);
  expect(refundDue({ ...order, refunds: [refund('a', '2'), refund('a', '3')] })).toBe(false);
});

test('a duplicate payment is owed even when the order was fulfilled', () => {
  const fulfilled = { ...order, status: 'FULFILLED' };
  expect(refundDue(fulfilled)).toBe(false);
  expect(refundDue({ ...fulfilled, extraTxHashes: ['b'] })).toBe(true);
  expect(refundDue({ ...fulfilled, extraTxHashes: ['b'], refunds: [refund('b', '5')] })).toBe(false);
});

test('an unpaid cancelled order owes nothing', () => {
  expect(refundDue({ ...order, paymentStatus: 'UNPAID', paidTxHash: null, paidAmount: null })).toBe(false);
});

test('the message names what is open', () => {
  expect(openWorkMessage({ pending: 0, refunds: 0, issues: 0 })).toBeNull();
  expect(openWorkMessage({ pending: 1, refunds: 0, issues: 0 })).toBe('Your stores have 1 pending order. Finish these first, then delete your account.');
  expect(openWorkMessage({ pending: 2, refunds: 1, issues: 3 })).toBe('Your stores have 2 pending orders, 1 refund still owed and 3 open order problems. Finish these first, then delete your account.');
});
