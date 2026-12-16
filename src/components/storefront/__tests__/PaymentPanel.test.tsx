import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PaymentPanel } from '@/components/storefront/PaymentPanel';
import { FreighterPayError, payWithFreighter } from '@/lib/stellar/freighterPay';

// Asks the server for exchange rates; ApproximatePrice.test.tsx covers it.
jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));

jest.mock('@/lib/stellar/freighterPay', () => ({ ...jest.requireActual('@/lib/stellar/freighterPay'), payWithFreighter: jest.fn() }));
jest.mock('qrcode', () => ({ __esModule: true, default: { toDataURL: jest.fn(async (text: string) => `data:image/png;base64,QR(${text.length})`) } }));

const payment = (over: Record<string, unknown> = {}) => ({
  payable: true, paymentStatus: 'UNPAID', assetCode: 'XLM', amount: '12.50', destination: 'GDEST123', memo: 'SC-ABC234DEFG', network: 'testnet',
  networkPassphrase: 'Test SDF Network ; September 2015', usdcIssuer: null, paidAt: null, txHash: null, uri: 'web+stellar:pay?destination=GDEST123&amount=12.50', ...over,
});
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { jest.useFakeTimers(); fetchMock = jest.fn(); global.fetch = fetchMock; (payWithFreighter as jest.Mock).mockReset(); });
afterEach(() => { jest.useRealTimers(); });
const flush = async (ms = 0) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };
const renderPanel = (props: { orderStatus?: string } = {}) => render(<PaymentPanel handle="GABC" number="3" orderStatus={props.orderStatus ?? 'PENDING'} />);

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
  expect(screen.getByText('Amount to pay')).toBeInTheDocument();
  expect(screen.getByText('Scan with a compatible Stellar wallet')).toBeInTheDocument();
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('Watching for your payment…');
  expect(status.querySelector('[aria-hidden="true"]')).toHaveClass('motion-safe:animate-pulse');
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
  await user.click(screen.getByRole('button', { name: 'Copy Stellar payment link' }));
  await flush();
  expect(writeText).toHaveBeenLastCalledWith(payment().uri);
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
  expect(screen.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', 'https://stellar.expert/explorer/testnet/tx/abc123hash');
  expect(screen.queryByText(/abc123hash/)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await flush(60000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('stops polling after 15 minutes; Check again loads once and restarts it', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment() }));
  renderPanel();
  await flush(); // the first load, so the polling timer exists before time moves on
  await flush(15 * 60 * 1000 + 5000);
  const calls = fetchMock.mock.calls.length;
  expect(screen.getByText('Still waiting?')).toBeInTheDocument();
  await flush(60000);
  expect(fetchMock.mock.calls.length).toBe(calls);
  await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Check again' }));
  await flush();
  expect(fetchMock.mock.calls.length).toBe(calls + 1);
  expect(screen.getByRole('status')).toHaveTextContent('Watching for your payment…');
  await flush(5000);
  expect(fetchMock.mock.calls.length).toBe(calls + 2);
});

test('a paid order links its transaction; a cancelled paid order says a refund is due', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment({ paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', txHash: 'h1' }) }));
  renderPanel({ orderStatus: 'CANCELLED' });
  await flush();
  expect(screen.getByText('This order was cancelled. Your payment was received, so contact the store about a refund.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Payment and refunds' })).toBeInTheDocument();
  expect(screen.queryByText('Payment received. Thank you!')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', 'https://stellar.expert/explorer/testnet/tx/h1');
});

test('a paid order with extra payments warns that it was paid twice, after a reload too, with a link per payment', async () => {
  fetchMock.mockImplementation(() => json(200, { payment: payment({ paymentStatus: 'PAID', txHash: 'h1', extraTxHashes: ['e1', 'e2'] }) }));
  renderPanel();
  await flush();
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('It looks like you paid twice. Contact the store about a refund.');
  expect(within(alert).getByRole('link', { name: 'View transaction 1' })).toHaveAttribute('href', 'https://stellar.expert/explorer/testnet/tx/e1');
  expect(within(alert).getByRole('link', { name: 'View transaction 2' })).toHaveAttribute('href', 'https://stellar.expert/explorer/testnet/tx/e2');
});

test('every payment view is reported to the page', async () => {
  const onPayment = jest.fn();
  fetchMock.mockImplementationOnce(() => json(200, { payment: payment() })).mockImplementation(() => json(200, { payment: payment({ paymentStatus: 'PAID', txHash: 'h' }) }));
  render(<PaymentPanel handle="GABC" number="3" orderStatus="PENDING" onPayment={onPayment} />);
  await flush();
  expect(onPayment).toHaveBeenLastCalledWith(expect.objectContaining({ paymentStatus: 'UNPAID' }));
  await flush(5000);
  expect(onPayment).toHaveBeenLastCalledWith(expect.objectContaining({ paymentStatus: 'PAID' }));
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
  expect(screen.getByRole('heading', { name: 'Payment' })).toBeInTheDocument();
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

describe('Pay with Varial', () => {
  const HASH = 'ab'.repeat(32);
  const paid = payment({ paymentStatus: 'PAID', paidAt: '2026-11-18T02:00:00.000Z', txHash: HASH });
  const setup = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const button = () => screen.queryByRole('button', { name: /Pay with Varial|Waiting for Varial/ });
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  const deferred = <T,>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

  test('shows the button and the QR hint only on an unpaid, payable, open order', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    const { unmount } = renderPanel();
    await flush();
    expect(screen.getByRole('button', { name: 'Pay with Varial' })).toBeEnabled();
    expect(screen.getByText('Scan with a compatible Stellar wallet')).toBeInTheDocument();
    unmount();
    for (const [over, status] of [[{ paymentStatus: 'PAID' }, 'PENDING'], [{ payable: false }, 'PENDING'], [{}, 'CANCELLED']] as const) {
      fetchMock.mockImplementation(() => json(200, { payment: payment(over) }));
      const r = renderPanel({ orderStatus: status });
      await flush();
      expect(button()).not.toBeInTheDocument();
      r.unmount();
    }
  });

  test('pays, reports the hash to the server and shows Paid without waiting for a poll', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => json(200, { payment: init?.method === 'POST' ? paid : payment() }));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(payWithFreighter).toHaveBeenCalledWith(expect.objectContaining({ memo: 'SC-ABC234DEFG', destination: 'GDEST123' }));
    expect(posts()).toHaveLength(1);
    const [url, init] = posts()[0];
    expect(url).toBe('/api/shopper/orders/3/payment');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ store: 'GABC', txHash: HASH });
    expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${HASH}`);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('once a payment is sent, the QR code, address and memo are hidden so it is not paid again', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    expect(await screen.findByAltText('QR code to pay order #3')).toBeInTheDocument();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.queryByAltText('QR code to pay order #3')).not.toBeInTheDocument();
    expect(screen.queryByText('GDEST123')).not.toBeInTheDocument();
    expect(screen.queryByText('SC-ABC234DEFG')).not.toBeInTheDocument();
    expect(screen.getByText('12.50 XLM')).toBeInTheDocument();
  });

  test('the order turning Paid while Freighter is open removes the button; a second payment then sent is warned about', async () => {
    const SECOND = 'cd'.repeat(32);
    let view = payment();
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => json(200, { payment: init?.method === 'POST' ? { ...view, extraTxHashes: [SECOND] } : view }));
    const pending = deferred<{ txHash: string }>();
    (payWithFreighter as jest.Mock).mockReturnValue(pending.promise);
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    view = paid; // paid meanwhile from another wallet
    await flush(5000);
    expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
    expect(button()).not.toBeInTheDocument();
    pending.resolve({ txHash: SECOND });
    await flush();
    expect(JSON.parse(posts()[0][1].body)).toEqual({ store: 'GABC', txHash: SECOND });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('It looks like you paid twice. Contact the store about a refund.');
    expect(within(alert).getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${SECOND}`);
  });

  test('a report the server could not match yet is retried, so a second payment is still caught', async () => {
    const SECOND = 'cd'.repeat(32);
    let postCount = 0;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return json(200, { payment: paid });
      postCount++;
      // First report: throttled or not indexed yet, so the paid view does not mention it. Second: recorded.
      return postCount === 1 ? json(200, { payment: { ...paid, extraTxHashes: [] } }) : json(200, { payment: { ...paid, extraTxHashes: [SECOND] } });
    });
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: SECOND });
    fetchMock.mockImplementationOnce(() => json(200, { payment: payment() }));
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(posts()).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await flush(6000);
    expect(posts()).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent('It looks like you paid twice.');
    await flush(60000);
    expect(posts()).toHaveLength(2);
  });

  test('a failed report is retried at most three times', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => (init?.method === 'POST' ? Promise.reject(new Error('offline')) : json(200, { payment: payment() })));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    await flush(120000);
    expect(posts()).toHaveLength(4);
  });

  test('a report the server accounted for (it settled the order with it) is not retried', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => json(200, { payment: init?.method === 'POST' ? paid : payment() }));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    await flush(60000);
    expect(posts()).toHaveLength(1);
  });

  test('re-sending the payment that settled the order is not a double payment (no extras, no warning)', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => json(200, { payment: init?.method === 'POST' ? { ...paid, extraTxHashes: [] } : payment() }));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('is busy and ignores further presses while Freighter is open', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    const pending = deferred<{ txHash: string }>();
    (payWithFreighter as jest.Mock).mockReturnValue(pending.promise);
    renderPanel();
    await flush();
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Pay with Varial' }));
    const busy = screen.getByRole('button', { name: 'Waiting for Varial…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    await user.click(busy);
    expect(payWithFreighter).toHaveBeenCalledTimes(1);
    pending.reject(new FreighterPayError('You cancelled the payment in Varial. Nothing was sent.', 'cancelled'));
    await flush();
  });

  test('a sent payment the server has not matched yet says so, hides the button, and turns Paid on a later poll', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent('Payment sent. Waiting for the network to confirm it…');
    expect(button()).not.toBeInTheDocument();
    fetchMock.mockImplementation(() => json(200, { payment: paid }));
    await flush(5000);
    expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
  });

  test('a failed report after a successful payment is not an error: it shows Payment sent and keeps polling', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => (init?.method === 'POST' ? json(500, {}) : json(200, { payment: payment() })));
    (payWithFreighter as jest.Mock).mockResolvedValue({ txHash: HASH });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Payment sent. Waiting for the network to confirm it…');
    const before = fetchMock.mock.calls.length;
    await flush(5000);
    expect(fetchMock.mock.calls.length).toBe(before + 1);
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    await flush(5000);
    expect(screen.getByRole('status')).toHaveTextContent('Payment sent.');
  });

  test('a Freighter error is shown as an alert, the button works again, and the QR code stays', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockRejectedValue(new FreighterPayError("Your Varial account isn't funded on Testnet yet.", 'unfunded'));
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent("Your Varial account isn't funded on Testnet yet.");
    expect(screen.getByRole('button', { name: 'Pay with Varial' })).toBeEnabled();
    expect(screen.getByAltText('QR code to pay order #3')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Watching for your payment…');
    expect(posts()).toHaveLength(0);
  });

  test('no wallet found: an install prompt (link to Varial, and a reload once installed) instead of an error', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockRejectedValue(new FreighterPayError("Varial isn't installed. Install it, or scan the QR code with another wallet.", 'not-installed'));
    const reload = jest.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    const prompt = screen.getByRole('alert');
    expect(prompt).toHaveTextContent("Varial isn't installed.");
    const install = within(prompt).getByRole('link', { name: /Install Varial/ });
    expect(install).toHaveAttribute('href', 'https://www.varialwallet.com/');
    expect(install).toHaveAttribute('target', '_blank');
    expect(install).toHaveAttribute('rel', 'noopener noreferrer');
    expect(prompt).toHaveTextContent('You can also scan the QR with a Stellar Testnet wallet that supports SEP-7 payment links.');
    expect(screen.getByAltText('QR code to pay order #3')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    await setup().click(within(prompt).getByRole('button', { name: "I've installed it" }));
    expect(reload).toHaveBeenCalled();
  });

  test('an unexpected error shows the generic message', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockRejectedValue(new Error('boom'));
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent("The payment didn't go through. Nothing was sent. Try again, or scan the QR code.");
  });

  test('a timeout hides the button so the shopper is not offered a second payment, and polling continues', async () => {
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    (payWithFreighter as jest.Mock).mockRejectedValue(new FreighterPayError("The network didn't confirm the payment in time. Don't pay again yet: this page updates once it arrives.", 'timeout'));
    renderPanel();
    await flush();
    await setup().click(screen.getByRole('button', { name: 'Pay with Varial' }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent("Don't pay again yet");
    expect(button()).not.toBeInTheDocument();
    fetchMock.mockImplementation(() => json(200, { payment: paid }));
    await flush(5000);
    expect(screen.getByText('Payment received. Thank you!')).toBeInTheDocument();
  });
});

test('a cancelled, fully refunded order says so, and a refresh re-reads the records', async () => {
  const refunds = (state: 'NONE' | 'FULL') => ({ payments: [{ hash: 'h1', kind: 'PRIMARY', originalAmount: '20.00', refunded: state === 'FULL' ? '20.00' : '0.00', remaining: state === 'FULL' ? '0.00' : '20.00', state }], records: [] });
  fetchMock.mockImplementationOnce(() => json(200, { payment: payment({ paymentStatus: 'PAID', txHash: 'h1', refunds: refunds('NONE') }) }));
  const view = render(<PaymentPanel handle="GABC" number="3" orderStatus="CANCELLED" />);
  await flush();
  expect(screen.getByText(/contact the store about a refund/)).toBeInTheDocument();
  fetchMock.mockImplementation(() => json(200, { payment: payment({ paymentStatus: 'PAID', txHash: 'h1', refunds: refunds('FULL') }) }));
  view.rerender(<PaymentPanel handle="GABC" number="3" orderStatus="CANCELLED" refresh={1} />);
  await flush();
  expect(screen.getByText('This order was cancelled and your payment was refunded.')).toBeInTheDocument();
  expect(screen.queryByText('Payment received. Thank you!')).not.toBeInTheDocument();
});

test('a paid order says when its refund records could not be refreshed, and recovers', async () => {
  const paid = () => json(200, { payment: payment({ paymentStatus: 'PAID', txHash: 'h1' }) });
  fetchMock.mockImplementationOnce(paid).mockImplementationOnce(() => json(500, {})).mockImplementation(paid);
  const view = render(<PaymentPanel handle="GABC" number="3" orderStatus="PENDING" />);
  await flush();
  view.rerender(<PaymentPanel handle="GABC" number="3" orderStatus="PENDING" refresh={1} />);
  await flush();
  expect(screen.getByText(/Couldn't refresh the refund records/)).toBeInTheDocument();
  await act(async () => { screen.getByRole('button', { name: 'Try again' }).click(); });
  await flush();
  expect(screen.queryByText(/Couldn't refresh the refund records/)).not.toBeInTheDocument();
});

describe('polling an unpaid order that cannot be read', () => {
  const setupDenied = (answer: () => Promise<Response>) => {
    const onDenied = jest.fn();
    fetchMock.mockImplementationOnce(() => json(200, { payment: payment() })).mockImplementation(answer);
    render(<PaymentPanel handle="GABC" number="3" orderStatus="PENDING" onDenied={onDenied} />);
    return onDenied;
  };

  test('a 404 asks the page to check the session', async () => {
    const onDenied = setupDenied(() => json(404, { error: 'Order not found' }));
    await flush();
    expect(onDenied).not.toHaveBeenCalled();
    await flush(5000);
    expect(onDenied).toHaveBeenCalled();
  });

  test('a temporary failure says so without asking for another payment, and clears when it works again', async () => {
    const onDenied = setupDenied(() => json(500, {}));
    await flush();
    await flush(5000);
    expect(screen.getByRole('status')).toHaveTextContent('Watching for your payment…'); // one miss is no alarm
    await flush(10_000);
    expect(onDenied).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't check for your payment. Still trying. If you already paid, don't pay again.");
    fetchMock.mockImplementation(() => json(200, { payment: payment() }));
    await flush(5000);
    expect(screen.getByRole('status')).toHaveTextContent('Watching for your payment…');
  });

  test('the session is not checked while the wallet is open', async () => {
    (payWithFreighter as jest.Mock).mockReturnValue(new Promise(() => undefined));
    const onDenied = setupDenied(() => json(404, {}));
    await flush();
    await act(async () => { screen.getByRole('button', { name: 'Pay with Varial' }).click(); });
    await flush(5000);
    expect(onDenied).not.toHaveBeenCalled();
  });
});
