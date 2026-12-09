/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { applyDiscount, normalizeCode, parseDiscountInput, type DiscountTerms } from '../rules';

const D = (v: string) => new Prisma.Decimal(v);
const NOW = new Date('2026-11-18T12:00:00Z');
const FUTURE = '2027-01-01T00:00:00.000Z';

describe('normalizeCode', () => {
  it('trims and upper-cases', () => expect(normalizeCode(' summer10 ')).toBe('SUMMER10'));
  it.each(['abc', 'a'.repeat(33), 'NO SPACES', 'ÜBER10', 42, null])('rejects %p', (v) => expect(normalizeCode(v)).toBeNull());
});

function messageOf(input: unknown): string {
  try { parseDiscountInput(input, NOW); } catch (e) { expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(400); return (e as ApiError).message; }
  throw new Error('did not throw');
}

describe('parseDiscountInput', () => {
  it('round-trips a percent code', () => {
    const t = parseDiscountInput({ code: ' save10 ', kind: 'PERCENT', percent: 10, expiresAt: FUTURE, maxUses: 5, oncePerShopper: true, evil: 1 }, NOW);
    expect(t).toEqual({ code: 'SAVE10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null, expiresAt: new Date(FUTURE), maxUses: 5, oncePerShopper: true });
    expect(t).not.toHaveProperty('evil');
  });
  it('round-trips a fixed code', () => {
    const t = parseDiscountInput({ code: 'FIVEOFF', kind: 'FIXED', amount: '5.5', assetCode: 'xlm', minTotal: 20 }, NOW);
    expect(t.kind).toBe('FIXED');
    expect(t.percent).toBeNull();
    expect(t.amount?.equals(D('5.5'))).toBe(true);
    expect(t.assetCode).toBe('XLM');
    expect(t.minTotal?.equals(D('20'))).toBe(true);
    expect(t.expiresAt).toBeNull();
    expect(t.maxUses).toBeNull();
    expect(t.oncePerShopper).toBe(false);
  });
  const base = { code: 'SAVE10', kind: 'PERCENT', percent: 10 };
  it.each([
    [{ ...base, code: 'abc' }, 'Enter a code of 4 to 32 letters, numbers or dashes.'],
    [{ ...base, percent: 0 }, 'Enter a percent from 1 to 99.'],
    [{ ...base, percent: 100 }, 'Enter a percent from 1 to 99.'],
    [{ ...base, percent: 12.5 }, 'Enter a percent from 1 to 99.'],
    [{ ...base, kind: 'OTHER' }, 'Enter a percent from 1 to 99.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: 0, assetCode: 'XLM' }, 'Enter an amount above 0.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: '-1', assetCode: 'XLM' }, 'Enter an amount above 0.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: '1e5', assetCode: 'XLM' }, 'Enter an amount above 0.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: 'abc', assetCode: 'XLM' }, 'Enter an amount above 0.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: Infinity, assetCode: 'XLM' }, 'Enter an amount above 0.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: '1.12345678', assetCode: 'XLM' }, 'Enter an amount with at most 7 decimal places.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: 5 }, 'Choose the currency for this code.'],
    [{ ...base, minTotal: 20 }, 'Choose the currency for this code.'],
    [{ ...base, minTotal: 0, assetCode: 'XLM' }, 'Enter a minimum above 0.'],
    [{ ...base, minTotal: '1.12345678', assetCode: 'XLM' }, 'Enter an amount with at most 7 decimal places.'],
    [{ ...base, expiresAt: '2026-01-01T00:00:00Z' }, 'Choose an expiry date in the future.'],
    [{ ...base, expiresAt: 'nonsense' }, 'Choose an expiry date in the future.'],
    [{ ...base, maxUses: 0 }, 'Enter a uses limit of 1 or more.'],
    [{ ...base, maxUses: 1.5 }, 'Enter a uses limit of 1 or more.'],
    [{ ...base, maxUses: 2147483648 }, 'Enter a uses limit of 2147483647 or less.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: '10000000000000', assetCode: 'XLM' }, 'Enter an amount of at most 13 digits before the decimal point.'],
    [{ code: 'SAVE10', kind: 'FIXED', amount: '10000000000000.5', assetCode: 'XLM' }, 'Enter an amount of at most 13 digits before the decimal point.'],
    [{ ...base, minTotal: '10000000000000', assetCode: 'XLM' }, 'Enter an amount of at most 13 digits before the decimal point.'],
  ])('%j -> %s', (input, message) => expect(messageOf(input)).toBe(message));
  it('accepts the largest uses limit and the largest 13-digit amounts', () => {
    expect(parseDiscountInput({ code: 'SAVE10', kind: 'PERCENT', percent: 10, maxUses: 2147483647 }, NOW).maxUses).toBe(2147483647);
    const t = parseDiscountInput({ code: 'SAVE10', kind: 'FIXED', amount: '9999999999999.9999999', assetCode: 'XLM', minTotal: '9999999999999' }, NOW);
    expect(t.amount?.equals(D('9999999999999.9999999'))).toBe(true);
    expect(t.minTotal?.equals(D('9999999999999'))).toBe(true);
  });
  it('rejects non-object input', () => expect(messageOf(null)).toBe('Enter a code of 4 to 32 letters, numbers or dashes.'));
});

const pct = (percent: number): DiscountTerms & { active: boolean; usedCount: number } => ({
  code: 'SAVE', kind: 'PERCENT', percent, amount: null, assetCode: null, minTotal: null, expiresAt: null, maxUses: null, oncePerShopper: false, active: true, usedCount: 0,
});
const cart = (subtotal: string, assetCode = 'XLM') => ({ subtotal: D(subtotal), assetCode });

describe('applyDiscount', () => {
  const run = (t: ReturnType<typeof pct>, c = cart('36.50'), used = false) => applyDiscount(t, c, NOW, used);
  it('refuses an inactive code', () => expect(run({ ...pct(10), active: false })).toEqual({ code: 'invalid', message: "That code isn't valid." }));
  it('refuses an expired code, at the instant itself', () => {
    expect(run({ ...pct(10), expiresAt: NOW })).toEqual({ code: 'expired', message: 'That code has expired.' });
    expect(run({ ...pct(10), expiresAt: new Date(NOW.getTime() + 1) })).toHaveProperty('discount');
  });
  it('refuses a used-up code', () => expect(run({ ...pct(10), maxUses: 3, usedCount: 3 })).toEqual({ code: 'used-up', message: 'That code has been used up.' }));
  it('refuses a code the shopper already used', () => {
    expect(run({ ...pct(10), oncePerShopper: true }, cart('36.50'), true)).toEqual({ code: 'already-used', message: "You've already used that code." });
    expect(run(pct(10), cart('36.50'), true)).toHaveProperty('discount');
  });
  it('refuses below the minimum', () => expect(run({ ...pct(10), assetCode: 'XLM', minTotal: D('20') }, cart('19.99'))).toEqual({ code: 'below-minimum', message: 'That code needs an order of at least 20.00 XLM.' }));
  it('reports the other asset before the minimum when both fail', () => {
    expect(run({ ...pct(10), assetCode: 'XLM', minTotal: D('20') }, cart('10', 'USDC'))).toEqual({ code: 'other-asset', message: 'That code is for orders in XLM.' });
  });
  it('refuses another asset, ignoring case', () => {
    expect(run({ ...pct(10), assetCode: 'XLM' }, cart('36.50', 'USDC'))).toEqual({ code: 'other-asset', message: 'That code is for orders in XLM.' });
    expect(run({ ...pct(10), assetCode: 'XLM' }, cart('36.50', 'xlm'))).toHaveProperty('discount');
  });
  it("names the code's asset, upper-cased, in the other-asset message", () => {
    expect(run({ ...pct(10), assetCode: 'usdc' }, cart('36.50', 'XLM'))).toEqual({ code: 'other-asset', message: 'That code is for orders in USDC.' });
  });
  it('refuses a discount that leaves nothing to pay', () => {
    const fixed = { ...pct(10), kind: 'FIXED' as const, percent: null, amount: D('36.50'), assetCode: 'XLM' };
    expect(run(fixed)).toEqual({ code: 'too-large', message: "That code can't be used on this order." });
  });
  it('takes 10% off 36.50', () => {
    const r = run(pct(10));
    if (!('discount' in r)) throw new Error('refused');
    expect(r.discount.toFixed()).toBe('3.65');
    expect(r.total.toFixed()).toBe('32.85');
  });
  it('is exact for 33% of 10', () => {
    const r = run(pct(33), cart('10'));
    if (!('discount' in r)) throw new Error('refused');
    expect(r.discount.toFixed()).toBe('3.3');
  });
  it('does not apply a discount that rounds down to zero', () => expect(run(pct(33), cart('0.0000002'))).toMatchObject({ code: 'too-large' }));
  it('takes a fixed 5 XLM off 36.50 XLM', () => {
    const r = run({ ...pct(10), kind: 'FIXED', percent: null, amount: D('5'), assetCode: 'XLM' });
    if (!('discount' in r)) throw new Error('refused');
    expect(r.total.toFixed()).toBe('31.5');
  });
});
