import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

export type BillingSettings = {
  storeLimit: number;
  firstStore: 'FREE' | 'TRIAL';
  trialDays: number;
  graceDays: number;
  billingAddress: string | null;
};

const SETTINGS_ID = 'default';

const settingsSelect = {
  storeLimit: true, firstStore: true, trialDays: true, graceDays: true, billingAddress: true,
} as const;

// The store limit for a new settings row: MAX_STORES_PER_OWNER when it is a whole number of at least 1, else 1.
function seedStoreLimit(): number {
  const raw = process.env.MAX_STORES_PER_OWNER?.trim() ?? '';
  if (!/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

// The single settings row, created with the schema defaults on first read. The env seeds the store limit only
// then; afterwards the row is the admin's and wins even if the env changes.
export async function readBillingSettings(tx: Prisma.TransactionClient = prisma): Promise<BillingSettings> {
  const existing = await tx.platformBillingSettings.findUnique({ where: { id: SETTINGS_ID }, select: settingsSelect });
  if (existing) return existing;
  // ON CONFLICT DO NOTHING: when two requests create the row at once, one insert is skipped and both read the
  // same row. Unlike catching a duplicate-key error, this also works inside a transaction, which that error aborts.
  await tx.platformBillingSettings.createMany({
    data: [{ id: SETTINGS_ID, storeLimit: seedStoreLimit() }], skipDuplicates: true,
  });
  return tx.platformBillingSettings.findUniqueOrThrow({ where: { id: SETTINGS_ID }, select: settingsSelect });
}
