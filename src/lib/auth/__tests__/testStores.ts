// A fake store table for route tests that run the real ownership guard against a mocked prisma.store.findFirst.
// Account OWNER owns s1 (its first store) and s2; account FOREIGN owns s-foreign. Each account's wallet has its id.
export const TEST_STORES = [
  { id: 's1', userId: 'OWNER', createdAt: new Date('2026-01-01T00:00:00Z') },
  { id: 's2', userId: 'OWNER', createdAt: new Date('2026-02-01T00:00:00Z') },
  { id: 's-foreign', userId: 'FOREIGN', createdAt: new Date('2026-01-01T00:00:00Z') },
];

type StoreWhere = { id?: unknown; userId?: unknown };

export function mockStoreTable(findFirst: jest.Mock) {
  findFirst.mockImplementation(async ({ where }: { where: StoreWhere }) => {
    const found = TEST_STORES.find((s) => (where.id === undefined || s.id === where.id)
      && (where.userId === undefined || s.userId === where.userId));
    return found ? { id: found.id, handle: found.id, name: '', createdAt: found.createdAt, userId: found.userId, user: { publicKey: found.userId } } : null;
  });
}
