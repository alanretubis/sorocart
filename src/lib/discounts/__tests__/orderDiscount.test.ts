/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { orderDiscountView } from '@/lib/discounts/orderDiscount';

const D = (v: string) => new Prisma.Decimal(v);

test('a discounted order shows its subtotal and the code with the amount taken off', () => {
  expect(orderDiscountView({ total: D('32.85'), subtotal: D('36.5'), discountCode: 'SUMMER10', discountAmount: D('3.65') }))
    .toEqual({ subtotal: '36.50', discount: { code: 'SUMMER10', amount: '3.65' } });
});

test('a full-price order, or one placed before discounts, shows its total as the subtotal and no discount', () => {
  expect(orderDiscountView({ total: D('5'), subtotal: null, discountCode: null, discountAmount: null })).toEqual({ subtotal: '5.00', discount: null });
  expect(orderDiscountView({ total: D('5'), subtotal: D('5'), discountCode: null, discountAmount: null })).toEqual({ subtotal: '5.00', discount: null });
});

test('a code without an amount, or an amount without a code, is not shown as a discount', () => {
  expect(orderDiscountView({ total: D('5'), subtotal: D('5'), discountCode: 'X', discountAmount: null }).discount).toBeNull();
  expect(orderDiscountView({ total: D('5'), subtotal: D('5'), discountCode: null, discountAmount: D('1') }).discount).toBeNull();
});

test('accepts amounts as decimal strings, as some queries return them', () => {
  expect(orderDiscountView({ total: '9.9', subtotal: '11', discountCode: 'TENOFF', discountAmount: '1.1' }))
    .toEqual({ subtotal: '11.00', discount: { code: 'TENOFF', amount: '1.10' } });
});
