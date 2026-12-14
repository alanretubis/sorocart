// A fake store table for route tests that run the real ownership guard against a mocked prisma.store.findFirst.
// OWNER owns s1 (its first store) and s2; FOREIGN owns s-foreign.
export const TEST_STORES = [
  { id: 's1', wallet: 'OWNER', createdAt: new Date('2026-01-01T00:00:00Z') },
  { id: 's2', wallet: 'OWNER', createdAt: new Date('2026-02-01T00:00:00Z') },
  { id: 's-foreign', wallet: 'FOREIGN', createdAt: new Date('2026-01-01T00:00:00Z') },
];

type StoreWhere = { id?: unknown; user?: { publicKey?: unknown } };

export function mockStoreTable(findFirst: jest.Mock) {
  findFirst.mockImplementation(async ({ where }: { where: StoreWhere }) => {
    const found = TEST_STORES.find((s) => (where.id === undefined || s.id === where.id)
      && (where.user?.publicKey === undefined || s.wallet === where.user.publicKey));
    return found ? { id: found.id, handle: found.id, name: '', createdAt: found.createdAt, user: { publicKey: found.wallet } } : null;
  });
}
