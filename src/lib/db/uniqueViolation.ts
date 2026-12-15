import { Prisma } from '@prisma/client';

// A duplicate key (P2002): another request inserted the same unique value first.
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
