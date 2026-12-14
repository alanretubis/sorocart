/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { loadStoreBilling, type BillingStatus } from '@/lib/billing/status';
import { STORE_UNAVAILABLE, billingRequiredAt, storeAvailable } from '@/lib/billing/availability';

jest.mock('@/lib/db/prisma', () => ({ prisma: { platformBillingPolicy: { findFirst: jest.fn() } } }));
jest.mock('@/lib/billing/status', () => ({ ...jest.requireActual('@/lib/billing/status'), loadStoreBilling: jest.fn() }));

const findPolicy = prisma.platformBillingPolicy.findFirst as jest.Mock;
const load = loadStoreBilling as jest.Mock;
const NOW = new Date('2030-01-01T00:00:00.000Z');
const billing = (status: BillingStatus) => ({ status, until: null, facts: {} });

beforeEach(() => jest.resetAllMocks());

test('the shopper copy is exact', () => {
  expect(STORE_UNAVAILABLE).toBe('This store is temporarily unavailable.');
});

test('billingRequiredAt reads only the mode of the policy in effect at now', async () => {
  findPolicy.mockResolvedValue({ mode: 'REQUIRED' });
  await expect(billingRequiredAt(NOW)).resolves.toBe(true);
  expect(findPolicy).toHaveBeenCalledWith({
    where: { canceledAt: null, effectiveAt: { lte: NOW } },
    orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
    select: { mode: true },
  });
  findPolicy.mockResolvedValue({ mode: 'SUBSCRIPTIONS' });
  await expect(billingRequiredAt(NOW)).resolves.toBe(false);
  findPolicy.mockResolvedValue(null);
  await expect(billingRequiredAt(NOW)).resolves.toBe(false);
});

test.each([[null], [{ mode: 'OFF' }], [{ mode: 'COMMISSION' }], [{ mode: 'SUBSCRIPTIONS' }]])(
  'with policy %p a store is available after one policy read and no billing load', async (policy) => {
    findPolicy.mockResolvedValue(policy);
    await expect(storeAvailable('s1', NOW)).resolves.toBe(true);
    expect(findPolicy).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

test.each<[BillingStatus, boolean]>([
  ['FREE', true], ['TRIAL', true], ['ACTIVE', true], ['GRACE', true], ['UNAVAILABLE', false],
])('under REQUIRED a %s store is available: %p', async (status, available) => {
  findPolicy.mockResolvedValue({ mode: 'REQUIRED' });
  load.mockResolvedValue(billing(status));
  await expect(storeAvailable('s1', NOW)).resolves.toBe(available);
  expect(load).toHaveBeenCalledWith('s1', NOW, prisma);
});
