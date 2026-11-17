import { Prisma } from '@prisma/client';

export const MONEY_PLACES = 7; // Stellar amounts have 7 decimal places.

// Floats are converted once, here, and everything after is exact decimal arithmetic.
export function toMoney(value: number): Prisma.Decimal {
  if (!Number.isFinite(value) || value < 0) throw new Error('Invalid amount');
  return new Prisma.Decimal(value).toDecimalPlaces(MONEY_PLACES, Prisma.Decimal.ROUND_HALF_UP);
}

// At least two decimals, no trailing zeros beyond that: "12.50", "0.0000001".
export function formatMoney(value: Prisma.Decimal): string {
  const plain = value.toDecimalPlaces(MONEY_PLACES, Prisma.Decimal.ROUND_HALF_UP).toFixed();
  const [whole, fraction = ''] = plain.split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}
