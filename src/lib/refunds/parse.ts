import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';

export function parseRefundHash(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new ApiError(400, 'Enter a 64-character transaction hash.');
  return value.toLowerCase();
}
export function parseRefundAmount(value: unknown): Prisma.Decimal {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,12})(?:\.\d{1,7})?$/.test(value)) {
    throw new ApiError(400, 'Enter a positive amount with at most seven decimal places.');
  }
  const amount = new Prisma.Decimal(value);
  if (!amount.gt(0)) throw new ApiError(400, 'Enter a positive refund amount.');
  return amount;
}
