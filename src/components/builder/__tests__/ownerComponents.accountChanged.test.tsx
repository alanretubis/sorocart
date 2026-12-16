import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CommissionStatements } from '@/components/billing/CommissionStatements';
import { CreateStoreDialog } from '@/components/builder/CreateStoreDialog';
import { DiscountsPanel } from '@/components/builder/DiscountsPanel';
import { MerchantBilling } from '@/components/builder/MerchantBilling';
import { OwnerIssueSection } from '@/components/builder/OwnerIssueSection';
import { RefundRecordForm } from '@/components/builder/RefundRecordForm';
import { StoreAddressField } from '@/components/builder/StoreAddressField';
import { StoreGoogleSignIn } from '@/components/builder/StoreGoogleSignIn';

// Another tab signed in to another account: the write is refused, its message shows, and what was typed stays.
const MESSAGE = 'You are now signed in to a different account. Reload this page to continue.';
let reads: (url: string) => unknown;
const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
  const write = (init?.method ?? 'GET') !== 'GET';
  return { ok: !write, status: write ? 409 : 200, json: async () => (write ? { error: MESSAGE, code: 'account_changed' } : reads(url)) } as Response;
});
beforeEach(() => { fetchMock.mockClear(); reads = () => ({}); global.fetch = fetchMock as unknown as typeof fetch; });

const writes = () => fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET');
// Every request named the account the component was given, and the one write was refused in view.
async function expectRefused() {
  expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
  expect(writes()).toHaveLength(1);
  for (const [url, init] of fetchMock.mock.calls) expect([url, new Headers(init?.headers).get('X-SoroCart-Account')]).toEqual([url, 'acct-A']);
}

test('Create store keeps the name and creates nothing', async () => {
  reads = () => ({ available: true, handle: 'cedar' });
  const onCreated = jest.fn();
  render(<CreateStoreDialog accountId="acct-A" open onOpenChange={jest.fn()} onCreated={onCreated} />);
  fireEvent.change(screen.getByLabelText('Store name'), { target: { value: 'Cedar' } });
  await screen.findByText('/s/cedar is available.');
  await userEvent.click(screen.getByRole('button', { name: 'Create store' }));
  await expectRefused();
  expect(screen.getByLabelText('Store name')).toHaveValue('Cedar');
  expect(onCreated).not.toHaveBeenCalled();
});

test('the store address keeps what was typed', async () => {
  reads = () => ({ available: true, handle: 'new-shop' });
  render(<StoreAddressField accountId="acct-A" store={{ id: 's-1', handle: 'shop', name: 'Shop' }} onRenamed={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Store address'), { target: { value: 'new-shop' } });
  await screen.findByText('/s/new-shop is available.');
  await userEvent.click(screen.getByRole('button', { name: 'Save address' }));
  await expectRefused();
  expect(screen.getByLabelText('Store address')).toHaveValue('new-shop');
});

test('a discount code keeps the form', async () => {
  reads = () => ({ discounts: [] });
  render(<DiscountsPanel accountId="acct-A" />);
  await userEvent.type(screen.getByLabelText('Code'), 'SAVE10');
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  await expectRefused();
  expect(screen.getByLabelText('Code')).toHaveValue('SAVE10');
});

test('Google credentials keep the form', async () => {
  reads = () => ({ configured: false, enabled: false, canConfigure: true, clientId: null, redirectUri: 'http://localhost/cb' });
  render(<StoreGoogleSignIn accountId="acct-A" />);
  await userEvent.type(await screen.findByLabelText('Google client ID'), 'id-1');
  await userEvent.type(screen.getByLabelText('Google client secret'), 'secret');
  await userEvent.click(screen.getByRole('button', { name: 'Save Google credentials' }));
  await expectRefused();
  expect(screen.getByLabelText('Google client ID')).toHaveValue('id-1');
});

test('enrolling in a plan', async () => {
  const plan = { id: 'p1', name: 'Basic', priceCents: 500, cadence: 'MONTHLY' };
  reads = (url) => (url.includes('/statements')
    ? { statements: [], page: 1, hasNext: false }
    : { mode: 'SUBSCRIPTIONS', commissionBps: null, enrollmentOpen: true, hasStore: true, subscription: null, plans: [plan], invoices: [], commissions: [], commissionTotals: [] });
  render(<MerchantBilling accountId="acct-A" ownerWallet="" />);
  await userEvent.click(await screen.findByRole('radio'));
  await screen.findByText('No commission statements have been issued.');
  await userEvent.click(screen.getByRole('button', { name: 'Enroll in plan' }));
  await expectRefused();
});

test('an issue reply keeps the text and does not read the thread again', async () => {
  reads = () => ({
    canOpen: false, shopperName: 'Sam',
    issues: [{ id: 'i1', reason: 'NOT_ARRIVED', status: 'OPEN', closeReason: null, unread: false, messages: [] }],
  });
  render(<OwnerIssueSection publicKey="acct-A" number={3} summary={{ status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', unread: false }} />);
  await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
  await userEvent.type(await screen.findByLabelText('Message'), 'On its way');
  await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
  await expectRefused();
  expect(screen.getByLabelText('Message')).toHaveValue('On its way');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('a refund is not prepared', async () => {
  const hash = 'ab'.repeat(32);
  render(<RefundRecordForm publicKey="acct-A" number={1} onRecorded={jest.fn()}
    initial={{ payments: [{ hash, kind: 'PRIMARY', originalAmount: '20.00', refunded: '0.00', remaining: '20.00', state: 'NONE' }], records: [] }} />);
  await userEvent.click(screen.getByRole('button', { name: 'Record a refund' }));
  await userEvent.click(screen.getByRole('button', { name: 'Prepare refund details' }));
  await expectRefused();
});

test('the admin statements name no account', async () => {
  reads = () => ({ statements: [], page: 1, hasNext: false });
  render(<CommissionStatements admin previewStore={null} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/statements?page=1');
  expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('X-SoroCart-Account')).toBeNull();
  await screen.findByText('No commission statements have been issued.');
});

describe('a refused read says why', () => {
  const refuseAll = () => { fetchMock.mockImplementation(async () => ({ ok: false, status: 409, json: async () => ({ error: MESSAGE, code: 'account_changed' }) } as Response)); };
  const original = fetchMock.getMockImplementation()!;
  afterEach(() => { fetchMock.mockImplementation(original); jest.useRealTimers(); });
  const issue = { status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', unread: false } as const;

  test('checking a store address', async () => {
    refuseAll();
    render(<StoreAddressField accountId="acct-A" store={{ id: 's-1', handle: 'shop', name: 'Shop' }} onRenamed={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Store address'), { target: { value: 'new-shop' } });
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
  });

  test('billing', async () => {
    refuseAll();
    render(<MerchantBilling accountId="acct-A" ownerWallet="" />);
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
  });

  test('opening an issue', async () => {
    refuseAll();
    render(<OwnerIssueSection publicKey="acct-A" number={3} summary={issue} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
  });

  test('an open issue stops checking for messages and keeps the reply being typed', async () => {
    jest.useFakeTimers();
    reads = () => ({ canOpen: false, shopperName: 'Sam', issues: [{ id: 'i1', ...issue, messages: [] }] });
    render(<OwnerIssueSection publicKey="acct-A" number={3} summary={issue} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
    fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'On its way' } });
    refuseAll();
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { jest.advanceTimersByTime(120_000); window.dispatchEvent(new Event('focus')); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Message')).toHaveValue('On its way');
  });
});
