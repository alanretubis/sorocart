/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { commissionAmount, recordCommissionCredit } from '../commission';

test.each<[string, string, number, string]>([
  ['10', '20', 250, '0.25'],
  ['10', '5', 250, '0.125'],
  ['10', '0', 250, '0'],
  ['10', '-1', 250, '0'],
  ['0.0000001', '0.0000001', 250, '0'],
  ['9999999999999.9999999', '9999999999999.9999999', 9999, '9998999999999.9999999'],
])('calculates a capped and rounded-down fee on %s payable and %s received', (payable, received, rate, result) => {
  expect(commissionAmount(new Prisma.Decimal(payable), new Prisma.Decimal(received), rate).toFixed()).toBe(result);
});

test('credits only the primary transfer and applies refunds against overpayment first', async () => {
  const ledger = {
    merchantCommission: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'commission', paidTxHash: 'primary', payable: new Prisma.Decimal(10), rateBps: 250,
        balance: new Prisma.Decimal('0.25'),
      }),
      update: jest.fn(),
    },
    commissionRefundCredit: { create: jest.fn() },
  };
  const tx = ledger as unknown as Prisma.TransactionClient;
  const refund = { id: 'refund', orderId: 'order', originalPaymentTxHash: 'primary', originalAmount: new Prisma.Decimal(20) };
  await recordCommissionCredit(tx, { ...refund, originalPaymentTxHash: 'duplicate' }, new Prisma.Decimal(20));
  await recordCommissionCredit(tx, refund, new Prisma.Decimal(10));
  expect(ledger.commissionRefundCredit.create).not.toHaveBeenCalled();

  await recordCommissionCredit(tx, refund, new Prisma.Decimal(15));
  expect(ledger.commissionRefundCredit.create).toHaveBeenCalledWith({
    data: { commissionId: 'commission', refundId: 'refund', amount: new Prisma.Decimal('0.125') },
  });
  expect(ledger.merchantCommission.update).toHaveBeenCalledWith({
    where: { id: 'commission' }, data: { balance: new Prisma.Decimal('0.125') },
  });
});
