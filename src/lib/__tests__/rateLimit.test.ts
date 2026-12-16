/** @jest-environment node */
import { prisma } from '@/lib/db/prisma';
import { LIMITS, clientAddress, enforceLimit } from '@/lib/rateLimit';

jest.mock('@/lib/db/prisma', () => ({ prisma: { rateLimit: { upsert: jest.fn(), deleteMany: jest.fn() } } }));
const { upsert, deleteMany } = jest.mocked(prisma.rateLimit);
const from = (address: string, headers = {}) => new Request('http://localhost/', { headers: { 'x-forwarded-for': address, ...headers } });
const NOW = new Date('2026-12-16T08:04:00Z');
const counted = (count: number) => upsert.mockResolvedValue({ count } as never);

beforeEach(() => { jest.resetAllMocks(); delete process.env.E2E_CLOCK; });
afterAll(() => { delete process.env.E2E_CLOCK; });

test('the address is the one our proxy added, and an IPv6 network counts as one caller', () => {
  expect(clientAddress(from('1.1.1.1, 203.0.113.7'))).toBe('203.0.113.7');
  expect(clientAddress(from('::ffff:203.0.113.7'))).toBe('203.0.113.7');
  expect(clientAddress(from('2001:db8:1:2:aaaa::1'))).toBe('2001:db8:1:2');
  expect(clientAddress(from('2001:0db8:1:2:bbbb:0:0:9'))).toBe('2001:db8:1:2');
  expect(clientAddress(from('2001:db8::1'))).toBe('2001:db8:0:0');
  expect(clientAddress(from('nonsense'))).toBe('unknown');
});

test('the last allowed request passes and the next is refused until the window ends', async () => {
  counted(LIMITS.contact);
  await expect(enforceLimit(from('203.0.113.7'), 'contact', NOW)).resolves.toBeUndefined();
  counted(LIMITS.contact + 1);
  await expect(enforceLimit(from('203.0.113.7'), 'contact', NOW)).rejects.toMatchObject({ status: 429, retryAfterSeconds: 360 });
});

test('callers, limits and windows are counted apart, and the key hides the address', async () => {
  counted(2);
  await enforceLimit(from('203.0.113.7'), 'contact', NOW);
  await enforceLimit(from('203.0.113.8'), 'contact', NOW);
  await enforceLimit(from('203.0.113.7'), 'checkout', NOW);
  await enforceLimit(from('203.0.113.7'), 'contact', new Date('2026-12-16T08:10:00Z'));
  const keys = upsert.mock.calls.map(([a]) => a.where.key);
  expect(new Set(keys).size).toBe(4);
  for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
  expect(deleteMany).not.toHaveBeenCalled();
  counted(1);
  await enforceLimit(from('203.0.113.7'), 'contact', NOW);
  expect(deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
});

test('a limiter failure lets the request through and is logged', async () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  upsert.mockRejectedValue(new Error('no table'));
  await expect(enforceLimit(from('203.0.113.7'), 'signIn', NOW)).resolves.toBeUndefined();
  expect(spy.mock.calls[0][0]).toContain('rate limit unavailable');
  spy.mockRestore();
});

test('the test client header counts only in browser tests', async () => {
  counted(2);
  process.env.E2E_CLOCK = '1';
  await enforceLimit(from('203.0.113.7'), 'contact', NOW);
  expect(upsert).not.toHaveBeenCalled();
  delete process.env.E2E_CLOCK;
  await enforceLimit(from('203.0.113.7', { 'x-sorocart-test-client': 'a' }), 'contact', NOW);
  await enforceLimit(from('203.0.113.7', { 'x-sorocart-test-client': 'b' }), 'contact', NOW);
  expect(upsert.mock.calls[0][0].where.key).toBe(upsert.mock.calls[1][0].where.key);
});
