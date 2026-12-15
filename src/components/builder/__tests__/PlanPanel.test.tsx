import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlanPanel } from '@/components/builder/PlanPanel';
import { ownerFetch } from '@/lib/ownerFetch';
import { PLAN_SEED } from '@/lib/plans/catalog';
import type { PlanView } from '@/lib/plans/view';
import { payWithWallet } from '@/lib/stellar/freighterPay';

jest.mock('@/lib/ownerFetch', () => ({ ...jest.requireActual('@/lib/ownerFetch'), ownerFetch: jest.fn() }));
jest.mock('@/lib/stellar/freighterPay', () => ({ payWithWallet: jest.fn() }));
jest.mock('@/hooks/useAvailableWallets', () => ({ useAvailableWallets: () => ['Varial'] }));

const base: PlanView = {
  required: true, status: 'FREE', plan: 'FREE', until: null, paidPlan: null, nextPlan: null, renewFrom: null, canTrial: true, trialDays: 14,
  canPay: true, suspendedReason: null, plans: [...PLAN_SEED], usage: { stores: 1, products: 4, ordersPerMonth: 0, storageMb: 0 }, invoices: [],
};
let view: PlanView;
let confirmation: 'paid' | 'pending';
const calls = () => jest.mocked(ownerFetch).mock.calls.map(([, url]) => String(url).replace('/api/account/plan', ''));

beforeEach(() => {
  view = base;
  confirmation = 'pending';
  jest.mocked(payWithWallet).mockReset().mockResolvedValue({ txHash: 'a'.repeat(64) });
  jest.mocked(ownerFetch).mockReset().mockImplementation(async (_account, url) => {
    const path = String(url).replace('/api/account/plan', '');
    const body = path === '/pay'
      ? { paid: false, payment: { invoiceId: 'i1', planName: 'Standard', amount: '9.00', memo: 'SCB-1', destination: 'G', usdcIssuer: 'G', networkPassphrase: 'n', horizonUrl: 'h' } }
      : path === '/pay/confirm' ? { result: confirmation } : view;
    return { ok: true, status: 200, json: async () => body } as Response;
  });
});
afterEach(() => jest.useRealTimers());

test('a sent but unconfirmed payment is only checked again, never paid again', async () => {
  jest.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  render(<PlanPanel accountId="a1" />);
  await user.click(await screen.findByRole('button', { name: 'Choose Standard' }));
  const dialog = screen.getByRole('dialog', { name: 'Pay for Standard' });
  await user.click(within(dialog).getByRole('button', { name: 'Pay with Varial' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(20_000); });
  expect(within(dialog).getByRole('alert')).toHaveTextContent("Don't pay again.");
  expect(within(dialog).queryByRole('button', { name: 'Pay with Varial' })).not.toBeInTheDocument();

  confirmation = 'paid';
  view = { ...base, status: 'ACTIVE', plan: 'STANDARD', paidPlan: 'STANDARD', canTrial: false, until: '2030-02-10T00:00:00.000Z', renewFrom: '2030-02-03T00:00:00.000Z' };
  await user.click(within(dialog).getByRole('button', { name: 'Check my payment' }));
  expect(await screen.findByText('Payment received. Your plan is up to date.')).toBeInTheDocument();
  expect(payWithWallet).toHaveBeenCalledTimes(1);
  expect(calls().filter((path) => path === '/pay')).toHaveLength(1);
});

test('a suspended account sees why and has no way to change its plan', async () => {
  view = { ...base, status: 'SUSPENDED', suspendedReason: 'Account review' };
  render(<PlanPanel accountId="a1" />);
  expect(await screen.findByText('Reason: Account review')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('nothing shows when plans are not in use', async () => {
  view = { ...base, required: false, status: 'NOT_REQUIRED', plan: null };
  const { container } = render(<PlanPanel accountId="a1" />);
  await act(async () => {});
  expect(container).toBeEmptyDOMElement();
});
