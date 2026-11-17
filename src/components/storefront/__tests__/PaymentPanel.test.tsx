import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PaymentPanel } from '@/components/storefront/PaymentPanel';

jest.mock('qrcode', () => ({ __esModule: true, default: { toDataURL: jest.fn(async (text: string) => `data:image/png;base64,QR(${text.length})`) } }));

const payment = (over: Record<string, unknown> = {}) => ({
  payable: true, paymentStatus: 'UNPAID', assetCode: 'XLM', amount: '12.50', destination: 'GDEST123', memo: 'SC-ABC234DEFG', network: 'testnet',
  networkPassphrase: 'Test SDF Network ; September 2015', usdcIssuer: null, paidAt: null, txHash: null, uri: 'web+stellar:pay?destination=GDEST123&amount=12.50', ...over,
});
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { jest.useFakeTimers(); fetchMock = jest.fn(); global.fetch = fetchMock; });
afterEach(() => { jest.useRealTimers(); });
const flush = async (ms = 0) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };
const renderPanel = (props: { orderStatus?: string } = {}) => render(<PaymentPanel publicKey="GABC" number="3" orderStatus={props.orderStatus ?? 'PENDING'} />);

test('an unpaid order shows the amount, address, memo, a warning, the QR code and a waiting status', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  renderPanel();
  await flush();
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/orders/3/payment?store=GABC');
  expect(screen.getByRole('heading', { name: 'Pay with Stellar' })).toBeInTheDocument();
  expect(screen.getByText('12.50 XLM')).toBeInTheDocument();
  expect(screen.getByText('GDEST123')).toBeInTheDocument();
  expect(screen.getByText('SC-ABC234DEFG')).toBeInTheDocument();
  expect(screen.getByText(/Include the memo exactly/)).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Waiting for payment');
  expect(await screen.findByAltText('QR code to pay order #3')).toHaveAttribute('src', expect.stringContaining('data:image/png'));
});

test('the copy buttons copy the address and the memo and say Copied', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  renderPanel();
  await flush();
  await user.click(screen.getByRole('button', { name: 'Copy address' }));
  await flush();
  expect(writeText).toHaveBeenLastCalledWith('GDEST123');
  expect(screen.getAllByText('Copied')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Copy memo' }));
  await flush();
  expect(writeText).toHaveBeenLastCalledWith('SC-ABC234DEFG');
  expect(screen.getAllByText('Copied').length).toBeGreaterThan(0);
});

test('polls every 5 seconds while unpaid, updates when paid, and then stops polling', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { payment: payment() }))
    .mockImplementationOnce(() => json(200, { payment: payment() }))
    .mockImplementation(() => json(200, { payment: payment({ paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', txHash: 'abc123hash' }) }));
  renderPanel();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await flush(5000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await flush(5000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
  expect(screen.getByText(/abc123hash/)).toBeInTheDocument();
  expect(screen.queryByRole('status', { name: /Waiting/ })).not.toBeInTheDocument();
  await flush(60000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('stops polling after 15 minutes and says how to keep checking', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  renderPanel();
  await flush(); // the first load, so the polling timer exists before time moves on
  await flush(15 * 60 * 1000 + 5000);
  const calls = fetchMock.mock.calls.length;
  expect(screen.getByText('Still waiting? Reload this page to keep checking.')).toBeInTheDocument();
  await flush(60000);
  expect(fetchMock.mock.calls.length).toBe(calls);
});

test('an order that is not payable says the store will arrange payment, with no address, memo or QR', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment({ payable: false, destination: null, memo: null, uri: null }) }));
  renderPanel();
  await flush();
  expect(screen.getByText('The store will contact you to arrange payment.')).toBeInTheDocument();
  expect(screen.queryByText('Copy address')).not.toBeInTheDocument();
  expect(screen.queryByAltText(/QR code/)).not.toBeInTheDocument();
  await flush(30000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('a cancelled, unpaid order tells the shopper not to pay', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  renderPanel({ orderStatus: 'CANCELLED' });
  await flush();
  expect(screen.getByText('This order was cancelled. Please do not send a payment.')).toBeInTheDocument();
  expect(screen.queryByText('SC-ABC234DEFG')).not.toBeInTheDocument();
});

test('a failed first load shows a retry; a failed later poll keeps the details', async () => {
  fetchMock.mockImplementationOnce(() => json(500, {}));
  renderPanel();
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the payment details.");
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Try again' }));
  await flush();
  expect(screen.getByText('SC-ABC234DEFG')).toBeInTheDocument();
  fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
  await flush(5000);
  expect(screen.getByText('SC-ABC234DEFG')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a USDC order names the asset and the issuer', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment({ assetCode: 'USDC', usdcIssuer: 'GISSUER123' }) }));
  renderPanel();
  await flush();
  expect(screen.getByText('12.50 USDC')).toBeInTheDocument();
  expect(screen.getByText(/GISSUER123/)).toBeInTheDocument();
});
