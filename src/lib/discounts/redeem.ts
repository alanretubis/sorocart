import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { type DiscountRefusal, type DiscountTerms, applyDiscount } from '@/lib/discounts/rules';

// A code that does not apply to this order. Thrown inside the checkout transaction, so the whole order rolls back.
export class DiscountConflict extends ApiError {
  constructor(public readonly refusal: DiscountRefusal) { super(409, refusal.message); }
}

export const INVALID_CODE: DiscountRefusal = { code: 'invalid', message: "That code isn't valid." };

export interface DiscountRow {
  id: string; code: string; kind: string; percent: number | null; amount: Prisma.Decimal | null; assetCode: string | null;
  minTotal: Prisma.Decimal | null; expiresAt: Date | null; maxUses: number | null; usedCount: number;
  oncePerShopper: boolean; active: boolean;
}

export function termsOf(row: DiscountRow): DiscountTerms & { active: boolean; usedCount: number } {
  return {
    code: row.code, kind: row.kind === 'FIXED' ? 'FIXED' : 'PERCENT', percent: row.percent,
    amount: row.amount === null ? null : new Prisma.Decimal(row.amount), assetCode: row.assetCode,
    minTotal: row.minTotal === null ? null : new Prisma.Decimal(row.minTotal), expiresAt: row.expiresAt,
    maxUses: row.maxUses, oncePerShopper: row.oncePerShopper, active: row.active, usedCount: row.usedCount,
  };
}

type Db = Pick<Prisma.TransactionClient, 'order'>;

// Orders by this account with this code that still hold a use (a cancelled order gave its use back).
export async function usedByShopper(db: Db, row: DiscountRow, accountId: string): Promise<boolean> {
  if (!row.oncePerShopper) return false;
  return (await db.order.count({ where: { discountCodeId: row.id, accountId, status: { not: 'CANCELLED' } } })) > 0;
}

// Takes one use of the code inside the caller's transaction.
//
// The conditional UPDATE comes first: it only matches a code that is active, unexpired and under its cap, and it
// takes the row lock. A second checkout with the same code waits on that lock, and Postgres re-checks the WHERE
// against the committed row once it is released, so the last use cannot be taken twice. The per-shopper count runs
// while the lock is held, so two checkouts by one shopper are serialized too. Any refusal after the increment throws
// and rolls back the whole transaction, the increment included.
export async function redeemInTransaction(
  tx: Prisma.TransactionClient,
  args: { storeId: string; accountId: string; code: string; subtotal: Prisma.Decimal; assetCode: string; now: Date },
): Promise<{ discountCodeId: string; code: string; discount: Prisma.Decimal; total: Prisma.Decimal }> {
  const { storeId, accountId, code, subtotal, assetCode, now } = args;
  const cart = { subtotal, assetCode };
  // "expiresAt" is a UTC timestamp without a zone; the instant is converted explicitly so the session time zone never matters.
  const locked = await tx.$queryRaw<DiscountRow[]>`
    UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1
    WHERE "storeId" = ${storeId} AND "code" = ${code} AND "active" = true
      AND ("expiresAt" IS NULL OR "expiresAt" > (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'))
      AND ("maxUses" IS NULL OR "usedCount" < "maxUses")
    RETURNING "id", "code", "kind"::text AS "kind", "percent", "amount", "assetCode", "minTotal", "expiresAt",
      "maxUses", "usedCount", "oncePerShopper", "active"`;

  const row = locked[0];
  if (!row) {
    // No use taken. Read the code again to say why: missing, inactive, expired or used up.
    const current = await tx.discountCode.findUnique({ where: { storeId_code: { storeId, code } } });
    if (!current) throw new DiscountConflict(INVALID_CODE);
    const result = applyDiscount(termsOf(current), cart, now, false);
    const reasons: DiscountRefusal['code'][] = ['invalid', 'expired', 'used-up'];
    // A use given back between the update and this read leaves the cap as the reason the update missed.
    throw new DiscountConflict('code' in result && reasons.includes(result.code) ? result : { code: 'used-up', message: 'That code has been used up.' });
  }

  const used = await usedByShopper(tx, row, accountId);
  // Checked as the code was before this checkout's own use, so the last allowed use is not refused.
  const result = applyDiscount({ ...termsOf(row), usedCount: row.usedCount - 1 }, cart, now, used);
  if ('code' in result) throw new DiscountConflict(result);
  return { discountCodeId: row.id, code: row.code, discount: result.discount, total: result.total };
}
