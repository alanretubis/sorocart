import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { MONEY_PLACES, formatMoney } from '@/lib/money';

export interface DiscountTerms {
  code: string;
  kind: 'PERCENT' | 'FIXED';
  percent: number | null;
  amount: Prisma.Decimal | null;
  assetCode: string | null;
  minTotal: Prisma.Decimal | null;
  expiresAt: Date | null;
  maxUses: number | null;
  oncePerShopper: boolean;
}

export type DiscountRefusal = {
  code: 'invalid' | 'expired' | 'used-up' | 'already-used' | 'below-minimum' | 'other-asset' | 'too-large';
  message: string;
};

// Refusals that read the same wherever they are reported (the rules, the checkout lock, the routes).
export const INVALID_CODE: DiscountRefusal = { code: 'invalid', message: "That code isn't valid." };
export const USED_UP: DiscountRefusal = { code: 'used-up', message: 'That code has been used up.' };

const CODE_PATTERN = /^[A-Z0-9-]{4,32}$/;
const ASSET_PATTERN = /^[a-zA-Z0-9]{1,12}$/;
// Decimal(20,7) leaves 13 digits before the point; Int columns stop at 2147483647.
const MAX_INTEGER_DIGITS = 13;
const MAX_USES = 2147483647;
const PLAIN_DECIMAL = /^\d+(\.\d+)?$/;

// The trimmed, upper-cased code, or null when it is not a valid code.
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

type Amount = { error: 'invalid' | 'places' | 'digits' } | { value: Prisma.Decimal };

// Owner amounts arrive as plain decimal strings or numbers. No exponent forms, signs or float math.
function parseAmount(input: unknown): Amount {
  const text = typeof input === 'number' ? (Number.isFinite(input) ? String(input) : '') : typeof input === 'string' ? input.trim() : '';
  if (!PLAIN_DECIMAL.test(text)) return { error: 'invalid' };
  const value = new Prisma.Decimal(text);
  if (value.lte(0)) return { error: 'invalid' };
  if (value.decimalPlaces() > MONEY_PLACES) return { error: 'places' };
  if (value.truncated().precision(true) > MAX_INTEGER_DIGITS) return { error: 'digits' };
  return { value };
}

const PLACES_MESSAGE = 'Enter an amount with at most 7 decimal places.';
const DIGITS_MESSAGE = 'Enter an amount of at most 13 digits before the decimal point.';

function money(input: unknown, invalidMessage: string): Prisma.Decimal {
  const parsed = parseAmount(input);
  if ('value' in parsed) return parsed.value;
  throw new ApiError(400, parsed.error === 'places' ? PLACES_MESSAGE : parsed.error === 'digits' ? DIGITS_MESSAGE : invalidMessage);
}

// Reads exactly the known fields; anything else in the input is dropped. Messages never repeat what was typed.
export function parseDiscountInput(input: unknown, now: Date = new Date()): DiscountTerms {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const code = normalizeCode(body.code);
  if (!code) throw new ApiError(400, 'Enter a code of 4 to 32 letters, numbers or dashes.');

  const kind = body.kind === 'FIXED' ? 'FIXED' : 'PERCENT';
  let percent: number | null = null;
  let amount: Prisma.Decimal | null = null;
  if (body.kind === 'FIXED') {
    amount = money(body.amount, 'Enter an amount above 0.');
  } else {
    const p = body.percent;
    if (body.kind !== 'PERCENT' || typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 99) throw new ApiError(400, 'Enter a percent from 1 to 99.');
    percent = p;
  }

  const hasAsset = body.assetCode !== undefined && body.assetCode !== null && body.assetCode !== '';
  const hasMin = body.minTotal !== undefined && body.minTotal !== null && body.minTotal !== '';
  let assetCode: string | null = null;
  if (hasAsset) {
    if (typeof body.assetCode !== 'string' || !ASSET_PATTERN.test(body.assetCode.trim())) throw new ApiError(400, 'Choose the currency for this code.');
    assetCode = body.assetCode.trim().toUpperCase();
  }
  const minTotal = hasMin ? money(body.minTotal, 'Enter a minimum above 0.') : null;
  if ((kind === 'FIXED' || minTotal) && !assetCode) throw new ApiError(400, 'Choose the currency for this code.');

  let expiresAt: Date | null = null;
  if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') {
    expiresAt = typeof body.expiresAt === 'string' ? new Date(body.expiresAt) : null;
    if (!expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) throw new ApiError(400, 'Choose an expiry date in the future.');
  }

  let maxUses: number | null = null;
  if (body.maxUses !== undefined && body.maxUses !== null && body.maxUses !== '') {
    if (typeof body.maxUses !== 'number' || !Number.isInteger(body.maxUses) || body.maxUses < 1) throw new ApiError(400, 'Enter a uses limit of 1 or more.');
    if (body.maxUses > MAX_USES) throw new ApiError(400, 'Enter a uses limit of 2147483647 or less.');
    maxUses = body.maxUses;
  }

  return { code, kind, percent, amount, assetCode, minTotal, expiresAt, maxUses, oncePerShopper: body.oncePerShopper === true };
}

// Checks run in the spec's order, so the first failing rule is the one reported.
export function applyDiscount(
  terms: DiscountTerms & { active: boolean; usedCount: number },
  cart: { subtotal: Prisma.Decimal; assetCode: string },
  now: Date,
  usedByShopper: boolean,
): { discount: Prisma.Decimal; total: Prisma.Decimal } | DiscountRefusal {
  if (!terms.active) return INVALID_CODE;
  if (terms.expiresAt && terms.expiresAt.getTime() <= now.getTime()) return { code: 'expired', message: 'That code has expired.' };
  if (terms.maxUses !== null && terms.usedCount >= terms.maxUses) return USED_UP;
  if (usedByShopper && terms.oncePerShopper) return { code: 'already-used', message: "You've already used that code." };
  if (terms.assetCode && terms.assetCode.toUpperCase() !== cart.assetCode.toUpperCase()) {
    return { code: 'other-asset', message: `That code is for orders in ${terms.assetCode.toUpperCase()}.` };
  }
  // A minimum always comes with the code's asset, which now matches the cart's.
  if (terms.minTotal && cart.subtotal.lt(terms.minTotal)) {
    return { code: 'below-minimum', message: `That code needs an order of at least ${formatMoney(terms.minTotal)} ${cart.assetCode}.` };
  }
  const raw = terms.kind === 'PERCENT' ? cart.subtotal.mul(terms.percent ?? 0).div(100) : (terms.amount ?? new Prisma.Decimal(0));
  const discount = raw.toDecimalPlaces(MONEY_PLACES, Prisma.Decimal.ROUND_DOWN);
  const total = cart.subtotal.minus(discount);
  if (discount.lte(0) || total.lte(0)) return { code: 'too-large', message: "That code can't be used on this order." };
  return { discount, total };
}
