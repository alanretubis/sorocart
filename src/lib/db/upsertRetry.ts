import { isUniqueViolation } from './uniqueViolation';

// Prisma's upsert can read "missing" and then insert, so when two requests create the same row at once
// (an owner's first draft save and first product), one fails with a duplicate key. By then the other
// request's row is there, so running the same upsert again finds it and applies its update.
export async function retryUpsert<T>(upsert: () => Promise<T>): Promise<T> {
  try {
    return await upsert();
  } catch (error) {
    if (isUniqueViolation(error)) return upsert();
    throw error;
  }
}
