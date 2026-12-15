import { render, screen } from '@testing-library/react';
import { StoreIdentity } from '@/components/admin/StoreIdentity';

const WALLET = `G${'B'.repeat(55)}`;

test('shows the owner wallet when the account has one', () => {
  render(<StoreIdentity store={{ name: 'Cedar', handle: 'cedar', user: { publicKey: WALLET, email: 'owner@example.com' } }} />);
  expect(screen.getByText(WALLET)).toBeInTheDocument();
  expect(screen.queryByText('owner@example.com')).not.toBeInTheDocument();
});

test('shows the owner email for an account without a wallet', () => {
  render(<StoreIdentity store={{ name: 'Cedar', handle: 'cedar', user: { publicKey: null, email: 'owner@example.com' } }} />);
  expect(screen.getByText('owner@example.com')).toBeInTheDocument();
});
