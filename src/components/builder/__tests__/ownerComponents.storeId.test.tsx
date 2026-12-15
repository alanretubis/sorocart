import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DiscountsPanel } from '@/components/builder/DiscountsPanel';
import { OwnerIssueSection } from '@/components/builder/OwnerIssueSection';
import { RefundRecordForm } from '@/components/builder/RefundRecordForm';
import { StoreGoogleSignIn } from '@/components/builder/StoreGoogleSignIn';
import { MerchantBilling } from '@/components/builder/MerchantBilling';
import { CommissionStatements } from '@/components/billing/CommissionStatements';
import type { RefundSummary } from '@/lib/refunds/types';

// Owner components name the selected store: reads in the query, writes in the JSON body.
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(() => json(500, { error: 'stop' })); global.fetch = fetchMock; });
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

test('DiscountsPanel lists the store\'s codes', async () => {
  fetchMock.mockImplementation(() => json(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" storeId="s-2" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/discounts?storeId=s-2');
});

test('OwnerIssueSection reads the issue of the store\'s order', async () => {
  render(<OwnerIssueSection publicKey="G" storeId="s-2" number={3} summary={{ status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', unread: false }} />);
  await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/orders/3/issue?storeId=s-2');
});

test('RefundRecordForm prepares the refund on the store\'s order', async () => {
  const ORIGINAL = 'ab'.repeat(32);
  const initial: RefundSummary = { payments: [{ hash: ORIGINAL, kind: 'PRIMARY', originalAmount: '20.00', refunded: '0.00', remaining: '20.00', state: 'NONE' }], records: [] };
  render(<RefundRecordForm publicKey="owner" storeId="s-2" number={1} initial={initial} onRecorded={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Record a refund' }));
  fireEvent.click(screen.getByRole('button', { name: 'Prepare refund details' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/orders/1/refunds/prepare');
  expect(bodyOf(fetchMock.mock.calls[0])).toEqual({ originalPaymentTxHash: ORIGINAL, storeId: 's-2' });
});

test('StoreGoogleSignIn reads the store\'s settings', async () => {
  render(<StoreGoogleSignIn accountId="acct-1" storeId="s-2" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/google-sign-in?storeId=s-2');
  expect((fetchMock.mock.calls[0][1] as RequestInit).body).toBeUndefined();
});

test('MerchantBilling and the owner\'s commission statements read the store\'s billing', async () => {
  render(<MerchantBilling accountId="acct-1" ownerWallet="G" storeId="s-2" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/billing?storeId=s-2');
  fetchMock.mockClear();
  render(<CommissionStatements accountId="acct-1" storeId="s-2" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/store/billing/statements?page=1&storeId=s-2');
});
