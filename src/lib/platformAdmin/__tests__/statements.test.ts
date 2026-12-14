/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { readStatements } from '@/lib/platformAdmin/statements';

jest.mock('@/lib/db/prisma', () => ({ prisma: { commissionStatement: { findFirst: jest.fn(), findMany: jest.fn() } } }));

// Statement st-own belongs to store s1; st-foreign to another owner's store.
const STATEMENTS = [
  { id: 'st-own', storeId: 's1', lines: [{ id: 'l1', amount: new Prisma.Decimal('1.5'), orderNumber: 7, transactionHash: 'h1', postedAt: new Date('2026-11-01T00:00:00Z') }] },
  { id: 'st-foreign', storeId: 's-foreign', lines: [{ id: 'l2', amount: new Prisma.Decimal('9'), orderNumber: 1, transactionHash: 'h2', postedAt: new Date('2026-11-01T00:00:00Z') }] },
];
type Where = Record<string, unknown>;
// Evaluates the where shapes readStatements builds: plain equality, `{ in: [...] }` and AND. Anything else fails loudly.
function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'AND') return (value as Where[]).every((w) => matches(row, w));
    if (value && typeof value === 'object') {
      if ('in' in value) return (value as { in: unknown[] }).in.includes(row[key]);
      throw new Error(`unsupported where ${key}`);
    }
    return row[key] === value;
  });
}
const findFirst = prisma.commissionStatement.findFirst as jest.Mock;
const findMany = prisma.commissionStatement.findMany as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  findFirst.mockImplementation(async ({ where }: { where: Where }) => STATEMENTS.find((s) => matches(s, where)) ?? null);
  findMany.mockResolvedValue([]);
});

const q = (params: Record<string, string>) => new URLSearchParams(params);

test("an owner with no store (null) cannot read any statement's lines by id, and nothing is queried", async () => {
  for (const id of ['st-foreign', 'st-own']) {
    await expect(readStatements(q({ id }), null)).rejects.toMatchObject({ status: 404, message: 'Statement not found.' });
  }
  expect(findFirst).not.toHaveBeenCalled();
});

test('an owner with no store (null) gets an empty page without a query, even with a wallet in the query', async () => {
  expect(await readStatements(q({ page: '2', wallet: 'GFOREIGN' }), null)).toEqual({ statements: [], page: 2, hasNext: false });
  expect(findMany).not.toHaveBeenCalled();
});

test("another store's statement id is 404 for an owner of s1, and the lookup keeps both storeId and id", async () => {
  await expect(readStatements(q({ id: 'st-foreign' }), 's1')).rejects.toMatchObject({ status: 404, message: 'Statement not found.' });
  expect(findFirst.mock.calls[0][0].where).toEqual({ AND: [{ storeId: 's1' }, { id: 'st-foreign' }] });
});

test("the owner's own statement returns its lines", async () => {
  expect(await readStatements(q({ id: 'st-own' }), 's1')).toEqual({
    lines: [{ id: 'l1', amount: '1.5', orderNumber: 7, transactionHash: 'h1', postedAt: new Date('2026-11-01T00:00:00Z') }],
  });
});

test("the owner's list is scoped to the store and ignores a wallet in the query", async () => {
  await readStatements(q({ wallet: 'GFOREIGN' }), 's1');
  expect(findMany.mock.calls[0][0].where).toEqual({ storeId: 's1' });
});
