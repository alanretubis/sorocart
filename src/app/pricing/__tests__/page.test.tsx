import { render, screen, within } from '@testing-library/react';
import PricingPage from '../page';
import { billingRequiredAt } from '@/lib/billing/status';
import { readBillingSettings } from '@/lib/billing/settings';
import { readPlans } from '@/lib/plans/limits';
import type { Plan } from '@/lib/plans/catalog';

class NotFound extends Error {}
jest.mock('next/navigation', () => ({ notFound: () => { throw new NotFound(); } }));
jest.mock('next/headers', () => ({ headers: async () => new Map() }));
jest.mock('@/lib/billing/status', () => ({ billingRequiredAt: jest.fn(), nowForRequest: () => new Date() }));
jest.mock('@/lib/billing/settings', () => ({ readBillingSettings: jest.fn() }));
jest.mock('@/lib/plans/limits', () => ({ readPlans: jest.fn() }));

const plans: Plan[] = [
  { key: 'FREE', name: 'Free', priceCents: 0, limits: { stores: 1, products: 10, ordersPerMonth: 30, storageMb: 100 } },
  { key: 'STANDARD', name: 'Standard', priceCents: 900, limits: { stores: 3, products: 100, ordersPerMonth: 300, storageMb: 1024 } },
  { key: 'PREMIUM', name: 'Premium', priceCents: 2950, limits: { stores: 10, products: 1000, ordersPerMonth: 3000, storageMb: 2048 } },
];
const settings = (billingAddress: string | null) => jest.mocked(readBillingSettings).mockResolvedValue({ trialDays: 14, graceDays: 7, billingAddress } as never);

beforeEach(() => {
  jest.mocked(billingRequiredAt).mockResolvedValue(true);
  jest.mocked(readPlans).mockResolvedValue(plans);
  settings('GADDRESS');
});

test('shows each plan with its price and limits while plans are in use', async () => {
  render(await PricingPage());
  const free = within(screen.getByRole('listitem', { name: 'Free' }));
  expect(free.getByText('$0')).toBeInTheDocument();
  expect(free.getByText('1 store')).toBeInTheDocument();
  const premium = within(screen.getByRole('listitem', { name: 'Premium' }));
  expect(premium.getByText('$29.50')).toBeInTheDocument();
  for (const text of ['10 stores', '1,000 products', '3,000 orders a month', '2 GB of files']) expect(premium.getByText(text)).toBeInTheDocument();
  expect(screen.getByText(/Try Standard free for 14 days/)).toBeInTheDocument();
  expect(screen.queryByText(/payments open soon/)).not.toBeInTheDocument();
});

test('says payments are not open while there is no address to pay to', async () => {
  settings(null);
  render(await PricingPage());
  expect(screen.getByText(/payments open soon/)).toBeInTheDocument();
});

test('does not exist while plans are not in use', async () => {
  jest.mocked(billingRequiredAt).mockResolvedValue(false);
  await expect(PricingPage()).rejects.toBeInstanceOf(NotFound);
});
