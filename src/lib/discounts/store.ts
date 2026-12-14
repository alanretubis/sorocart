import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import type { DiscountTerms } from '@/lib/discounts/rules';

export interface DiscountView {
  id: string;
  code: string;
  kind: 'PERCENT' | 'FIXED';
  percent: number | null;
  amount: string | null;
  assetCode: string | null;
  minTotal: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  usedCount: number;
  oncePerShopper: boolean;
  active: boolean;
  createdAt: string;
}

interface DiscountRow {
  id: string; code: string; kind: string; percent: number | null; amount: Prisma.Decimal | null; assetCode: string | null;
  minTotal: Prisma.Decimal | null; expiresAt: Date | null; maxUses: number | null; usedCount: number;
  oncePerShopper: boolean; active: boolean; createdAt: Date;
}

const money = (v: Prisma.Decimal | null) => (v ? formatMoney(new Prisma.Decimal(v)) : null);

function toView(row: DiscountRow): DiscountView {
  return {
    id: row.id, code: row.code, kind: row.kind === 'FIXED' ? 'FIXED' : 'PERCENT', percent: row.percent,
    amount: money(row.amount), assetCode: row.assetCode, minTotal: money(row.minTotal),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null, maxUses: row.maxUses, usedCount: row.usedCount,
    oncePerShopper: row.oncePerShopper, active: row.active, createdAt: row.createdAt.toISOString(),
  };
}

// Every function takes a store the caller has verified the session wallet owns.

// Newest first.
export async function listDiscounts(storeId: string): Promise<DiscountView[]> {
  const rows = await prisma.discountCode.findMany({ where: { storeId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return rows.map(toView);
}

export async function createDiscount(storeId: string, terms: DiscountTerms): Promise<DiscountView> {
  try {
    return toView(await prisma.discountCode.create({ data: { ...terms, storeId } }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ApiError(409, 'A code with that name already exists.');
    throw error;
  }
}

// Only a code of the given store can be changed; any other id is not found.
export async function setDiscountActive(storeId: string, id: string, active: boolean): Promise<DiscountView> {
  const existing = await prisma.discountCode.findFirst({ where: { id, storeId } });
  if (!existing) throw new ApiError(404, 'Code not found');
  return toView(await prisma.discountCode.update({ where: { id: existing.id }, data: { active } }));
}
