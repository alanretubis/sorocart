/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { formatMoney, toMoney } from '@/lib/money';

describe('toMoney', () => {
  test('rounds half up at 7 decimal places', () => {
    expect(toMoney(0.12345675).toString()).toBe('0.1234568');
    expect(toMoney(0.12345674).toString()).toBe('0.1234567');
  });
  test('adds exactly, unlike floats', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(toMoney(0.1).plus(toMoney(0.2)).equals(new Prisma.Decimal('0.3'))).toBe(true);
  });
  test.each([[NaN], [Infinity], [-1]])('rejects %s', (n) => {
    expect(() => toMoney(n)).toThrow();
  });
  test('accepts zero', () => { expect(toMoney(0).isZero()).toBe(true); });
});

describe('formatMoney', () => {
  test.each([
    ['12.5', '12.50'], ['12', '12.00'], ['0.0000001', '0.0000001'], ['1.2300000', '1.23'], ['1000', '1000.00'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatMoney(new Prisma.Decimal(input))).toBe(expected);
  });
});
