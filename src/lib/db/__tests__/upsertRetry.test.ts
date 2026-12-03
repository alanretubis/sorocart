/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { retryUpsert } from '@/lib/db/upsertRetry';

const known = (code: string) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'test' });

test('a duplicate key is tried once more, which finds the row the other request made', async () => {
  const upsert = jest.fn().mockRejectedValueOnce(known('P2002')).mockResolvedValueOnce({ id: 'u1' });
  await expect(retryUpsert(upsert)).resolves.toEqual({ id: 'u1' });
  expect(upsert).toHaveBeenCalledTimes(2);
});

test('a second duplicate key is not retried again', async () => {
  const upsert = jest.fn().mockRejectedValue(known('P2002'));
  await expect(retryUpsert(upsert)).rejects.toMatchObject({ code: 'P2002' });
  expect(upsert).toHaveBeenCalledTimes(2);
});

test.each([known('P2025'), new Error('offline')])('any other error is passed on at once', async (error) => {
  const upsert = jest.fn().mockRejectedValue(error);
  await expect(retryUpsert(upsert)).rejects.toBe(error);
  expect(upsert).toHaveBeenCalledTimes(1);
});
