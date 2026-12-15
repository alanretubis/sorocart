/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { loadStoreBilling, type BillingStatus } from '@/lib/billing/status';
import { STORE_UNAVAILABLE, storeAvailable } from '@/lib/billing/availability';

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));

const NOW = new Date('2030-01-01T00:00:00.000Z');

test('the shopper copy is exact', () => {
  expect(STORE_UNAVAILABLE).toBe('This store is temporarily unavailable.');
});

test.each<[BillingStatus, boolean]>([
  ['NOT_REQUIRED', true], ['FREE', true], ['TRIAL', true], ['ACTIVE', true], ['GRACE', true], ['UNAVAILABLE', false], ['SUSPENDED', false],
])('a %s store is available: %p', async (status, available) => {
  jest.mocked(loadStoreBilling).mockResolvedValue({ status, until: null, plan: null });
  await expect(storeAvailable('s1', NOW)).resolves.toBe(available);
  expect(loadStoreBilling).toHaveBeenCalledWith('s1', NOW, prisma);
});
