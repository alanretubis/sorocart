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

const findStore = (publicKey: string) => prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });

// Newest first. An owner with no saved store has no codes.
export async function listDiscounts(publicKey: string): Promise<DiscountView[]> {
  const store = await findStore(publicKey);
  if (!store) return [];
  const rows = await prisma.discountCode.findMany({ where: { storeId: store.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return rows.map(toView);
}

export async function createDiscount(publicKey: string, terms: DiscountTerms): Promise<DiscountView> {
  const store = await findStore(publicKey);
  if (!store) throw new ApiError(404, 'Save your store first, then add codes.');
  try {
    return toView(await prisma.discountCode.create({ data: { ...terms, storeId: store.id } }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ApiError(409, 'A code with that name already exists.');
    throw error;
  }
}

// Only a code of the owner's own store can be changed; any other id is not found.
export async function setDiscountActive(publicKey: string, id: string, active: boolean): Promise<DiscountView> {
  const store = await findStore(publicKey);
  const existing = store ? await prisma.discountCode.findFirst({ where: { id, storeId: store.id } }) : null;
  if (!existing) throw new ApiError(404, 'Code not found');
  return toView(await prisma.discountCode.update({ where: { id: existing.id }, data: { active } }));
}
