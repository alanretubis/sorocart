/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { bodyStoreId } from '@/lib/auth/session';

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const write = (query = '') => new Request(`http://localhost/api/store/layout${query}`, { method: 'POST' });

describe('bodyStoreId', () => {
  test('returns the body storeId', () => {
    expect(bodyStoreId(write(), { storeId: 's2' })).toBe('s2');
    expect(bodyStoreId(write('?storeId=s1'), { storeId: 's2' })).toBe('s2');
  });

  test('keeps a present but invalid body storeId for the ownership check to refuse', () => {
    expect(bodyStoreId(write('?storeId=s1'), { storeId: null })).toBeNull();
  });

  test('without storeId anywhere it is undefined (the first store)', () => {
    expect(bodyStoreId(write(), {})).toBeUndefined();
  });

  test('storeId only in the query is 400', () => {
    for (const query of ['?storeId=s1', '?storeId=', '?x=1&storeId=s1']) {
      expect(() => bodyStoreId(write(query), {})).toThrow(new ApiError(400, 'Send storeId in the request body.'));
    }
  });
});
