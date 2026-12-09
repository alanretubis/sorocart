/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { DiscountConflict, redeemInTransaction } from '@/lib/discounts/redeem';
import { createFakeShopperDb, FakeShopperDb } from '@/lib/shopper/__tests__/fakeShopperDb';

let db: FakeShopperDb;
const now = new Date('2026-11-18T12:00:00Z');
const dec = (v: string) => new Prisma.Decimal(v);
const code = (over: Record<string, unknown> = {}) => ({
  id: 'dc-1', storeId: 'st-a', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
  expiresAt: null, maxUses: null, usedCount: 0, oncePerShopper: false, active: true, createdAt: now, ...over,
});
const args = (over: Record<string, unknown> = {}) => ({ storeId: 'st-a', accountId: 'acc-1', code: 'SUMMER10', subtotal: dec('36.5'), assetCode: 'XLM', now, ...over });
const redeem = (over: Record<string, unknown> = {}) =>
  db.prisma.$transaction((tx) => redeemInTransaction(tx as Prisma.TransactionClient, args(over) as Parameters<typeof redeemInTransaction>[1])) as ReturnType<typeof redeemInTransaction>;
const refusal = async (over: Record<string, unknown> = {}) => {
  const error: DiscountConflict = await redeem(over).catch((e) => e);
  expect(error).toBeInstanceOf(DiscountConflict);
  expect(error.status).toBe(409);
  return error.refusal.code;
};
const used = () => db.discountCodes[0].usedCount;

beforeEach(() => { db = createFakeShopperDb(); });

test('takes one use and returns the discount, the total and the code', async () => {
  db.discountCodes.push(code());
  const r = await redeem();
  expect(r.discountCodeId).toBe('dc-1');
  expect(r.code).toBe('SUMMER10');
  expect(r.discount.toString()).toBe('3.65');
  expect(r.total.toString()).toBe('32.85');
  expect(used()).toBe(1);
});

test('the last allowed use is not refused (the terms are checked as they were before this use)', async () => {
  db.discountCodes.push(code({ maxUses: 3, usedCount: 2 }));
  await redeem();
  expect(used()).toBe(3);
});

test('the use is locked before the per-shopper count runs', async () => {
  db.discountCodes.push(code({ oncePerShopper: true }));
  await redeem();
  expect(db.calls).toEqual(['discount-lock', 'order-count']);
});

test.each([
  ['missing', [], 'invalid'],
  ['another store', [code({ storeId: 'st-b' })], 'invalid'],
  ['inactive', [code({ active: false })], 'invalid'],
  ['expired', [code({ expiresAt: new Date('2026-11-18T11:59:59Z') })], 'expired'],
  ['expiring right now', [code({ expiresAt: now })], 'expired'],
  ['used up', [code({ maxUses: 2, usedCount: 2 })], 'used-up'],
])('a code that is %s takes no use and reports %p', async (_label, rows, expected) => {
  db.discountCodes.push(...rows);
  expect(await refusal()).toBe(expected);
  expect(db.discountCodes.map((d) => d.usedCount)).toEqual(rows.map((r) => r.usedCount));
  expect(db.calls).toEqual(['discount-lock']);
});

test('an unexpired code still applies', async () => {
  db.discountCodes.push(code({ expiresAt: new Date('2026-11-18T12:00:01Z') }));
  await redeem();
  expect(used()).toBe(1);
});

test("once per shopper: an earlier non-cancelled order by the account is refused, and the use is given back", async () => {
  db.discountCodes.push(code({ oncePerShopper: true, usedCount: 1 }));
  db.orders.push({ id: 'o1', accountId: 'acc-1', discountCodeId: 'dc-1', status: 'FULFILLED' });
  expect(await refusal()).toBe('already-used');
  expect(used()).toBe(1);
});

test('once per shopper: a cancelled earlier order, or another shopper\'s order, does not count', async () => {
  db.discountCodes.push(code({ oncePerShopper: true }));
  db.orders.push({ id: 'o1', accountId: 'acc-1', discountCodeId: 'dc-1', status: 'CANCELLED' }, { id: 'o2', accountId: 'acc-2', discountCodeId: 'dc-1', status: 'PENDING' });
  await redeem();
  expect(used()).toBe(1);
});

test.each([
  ['other-asset', { assetCode: 'USDC' }, {}],
  ['below-minimum', { assetCode: 'XLM', minTotal: dec('40') }, {}],
  ['too-large', { kind: 'FIXED', percent: null, amount: dec('36.5'), assetCode: 'XLM' }, {}],
])('a cart the code does not fit (%s) is refused and the use is given back', async (expected, over, cart) => {
  db.discountCodes.push(code(over));
  expect(await refusal(cart)).toBe(expected);
  expect(used()).toBe(0);
});

test('the refusal carries the shopper-facing message', async () => {
  db.discountCodes.push(code({ maxUses: 1, usedCount: 1 }));
  const error: DiscountConflict = await redeem().catch((e) => e);
  expect(error.message).toBe('That code has been used up.');
  expect(error.refusal).toEqual({ code: 'used-up', message: 'That code has been used up.' });
});
