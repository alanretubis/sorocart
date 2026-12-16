import { render, screen, within } from '@testing-library/react';
import { AccountPlans } from '../AccountPlans';
import type { Plan } from '@/lib/plans/catalog';

const plans: Plan[] = [
  { key: 'FREE', name: 'Free', priceCents: 0, limits: { stores: 1, products: 10, ordersPerMonth: 30, storageMb: 100 } },
  { key: 'STANDARD', name: 'Standard', priceCents: 900, limits: { stores: 3, products: 100, ordersPerMonth: 300, storageMb: 1024 } },
];

test('lists each plan with its price and limits, and links to the pricing page while plans are on', () => {
  render(<AccountPlans plans={plans} inUse />);
  const rows = screen.getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  expect(within(rows[1]).getByText(/Standard/)).toHaveTextContent('$9.00 a month');
  expect(rows[1]).toHaveTextContent('3 stores, 100 products, 300 orders a month, 1 GB of files');
  expect(screen.getByRole('link', { name: 'pricing page' })).toHaveAttribute('href', '/pricing');
});

test('says how to turn plans on while they are off', () => {
  render(<AccountPlans plans={plans} inUse={false} />);
  expect(screen.getByText(/Plans are off/)).toHaveTextContent('Billing settings');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
