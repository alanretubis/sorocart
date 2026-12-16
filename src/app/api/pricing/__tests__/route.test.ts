/** @jest-environment node */
import { GET } from '../route';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({ prisma: { platformBillingPolicy: { findFirst: jest.fn() } } }));
const policy = prisma.platformBillingPolicy.findFirst as unknown as jest.Mock;

test.each([['REQUIRED', true], ['SUBSCRIPTIONS', false], ['COMMISSION', false], ['OFF', false]])('in billing mode %s, pricing is visible: %s', async (mode, visible) => {
  policy.mockResolvedValue({ mode });
  const response = await GET(new Request('http://localhost/api/pricing'));
  expect(await response.json()).toEqual({ visible });
});

test('with no billing mode ever saved, pricing is hidden', async () => {
  policy.mockResolvedValue(null);
  expect(await (await GET(new Request('http://localhost/api/pricing'))).json()).toEqual({ visible: false });
});
