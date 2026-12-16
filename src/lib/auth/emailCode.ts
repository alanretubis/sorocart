import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

// Shared by shopper and owner emailed codes: only this HMAC, keyed by the requesting browser's token, is stored.
export const digestCode = (token: string, code: string) => createHmac('sha256', token).update(code).digest();

// A serializable transaction, retried up to twice on a serialization failure (P2034).
export async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034' || attempt >= 2) throw error;
    }
  }
}
