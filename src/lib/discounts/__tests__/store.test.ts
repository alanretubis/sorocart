/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { parseDiscountInput } from '@/lib/discounts/rules';
import { createDiscount, listDiscounts, setDiscountActive } from '@/lib/discounts/store';

jest.mock('@/lib/db/prisma', () => ({ prisma: {
  store: { findFirst: jest.fn() },
  discountCode: { findMany: jest.fn(), create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
} }));

const dec = (v: string) => new Prisma.Decimal(v);
const row = (over: Record<string, unknown> = {}) => ({
  id: 'd1', storeId: 'st', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
  expiresAt: null, maxUses: null, usedCount: 0, oncePerShopper: false, active: true, createdAt: new Date('2026-11-18T01:00:00Z'), ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  (prisma.store.findFirst as jest.Mock).mockResolvedValue({ id: 'st' });
});

test("lists the owner's store codes newest first, with amounts and dates as text", async () => {
  (prisma.discountCode.findMany as jest.Mock).mockResolvedValue([
    row({ id: 'd2', code: 'FIVEOFF', kind: 'FIXED', percent: null, amount: dec('5'), assetCode: 'XLM', minTotal: dec('20.5'), expiresAt: new Date('2027-01-01T00:00:00Z'), maxUses: 50, usedCount: 2 }),
    row(),
  ]);
  const list = await listDiscounts('OWNER');
  expect(prisma.store.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { user: { publicKey: 'OWNER' } } }));
  expect(prisma.discountCode.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId: 'st' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }));
  expect(list[0]).toEqual({
    id: 'd2', code: 'FIVEOFF', kind: 'FIXED', percent: null, amount: '5.00', assetCode: 'XLM', minTotal: '20.50',
    expiresAt: '2027-01-01T00:00:00.000Z', maxUses: 50, usedCount: 2, oncePerShopper: false, active: true, createdAt: '2026-11-18T01:00:00.000Z',
  });
  expect(list[1]).toMatchObject({ code: 'SUMMER10', percent: 10, amount: null });
});

test('an owner without a store has no codes', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  expect(await listDiscounts('OWNER')).toEqual([]);
  expect(prisma.discountCode.findMany).not.toHaveBeenCalled();
});

test('creates a code in the owner store', async () => {
  (prisma.discountCode.create as jest.Mock).mockResolvedValue(row());
  const terms = parseDiscountInput({ code: 'summer10', kind: 'PERCENT', percent: 10 });
  const view = await createDiscount('OWNER', terms);
  expect(prisma.discountCode.create).toHaveBeenCalledWith({ data: { ...terms, storeId: 'st' } });
  expect(view).toMatchObject({ id: 'd1', code: 'SUMMER10', active: true, usedCount: 0 });
});

test('a duplicate code in the store is a 409', async () => {
  (prisma.discountCode.create as jest.Mock).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
  await expect(createDiscount('OWNER', parseDiscountInput({ code: 'SUMMER10', kind: 'PERCENT', percent: 10 })))
    .rejects.toMatchObject({ status: 409, message: 'A code with that name already exists.' });
});

test('other errors from the database are not turned into a 409', async () => {
  (prisma.discountCode.create as jest.Mock).mockRejectedValue(new Error('down'));
  await expect(createDiscount('OWNER', parseDiscountInput({ code: 'SUMMER10', kind: 'PERCENT', percent: 10 }))).rejects.toThrow('down');
});

test('deactivates and reactivates a code of the owner store', async () => {
  (prisma.discountCode.findFirst as jest.Mock).mockResolvedValue(row());
  (prisma.discountCode.update as jest.Mock).mockResolvedValue(row({ active: false }));
  const view = await setDiscountActive('OWNER', 'd1', false);
  expect(prisma.discountCode.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'd1', storeId: 'st' } }));
  expect(prisma.discountCode.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { active: false } });
  expect(view.active).toBe(false);
});

test("another store's code id is a 404 and nothing changes", async () => {
  (prisma.discountCode.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(setDiscountActive('OWNER', 'foreign', true)).rejects.toMatchObject({ status: 404 });
  expect(prisma.discountCode.update).not.toHaveBeenCalled();
});
