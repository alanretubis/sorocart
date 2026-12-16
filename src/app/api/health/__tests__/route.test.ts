/** @jest-environment node */
import { GET } from '@/app/api/health/route';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({ prisma: { $queryRaw: jest.fn() } }));
const query = jest.mocked(prisma.$queryRaw);
beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('200 while the database answers', async () => {
  query.mockResolvedValue([] as never);
  const response = await GET();
  expect([response.status, await response.json()]).toEqual([200, { status: 'ok', database: 'ok' }]);
});

test('503 without details when the database fails or hangs', async () => {
  query.mockRejectedValue(new Error('secret host') as never);
  const failed = await GET();
  expect([failed.status, await failed.json()]).toEqual([503, { status: 'unavailable', database: 'unavailable' }]);
  jest.useFakeTimers();
  query.mockReturnValue(new Promise(() => undefined) as never);
  const hanging = GET();
  await jest.advanceTimersByTimeAsync(3_000);
  expect((await hanging).status).toBe(503);
});
