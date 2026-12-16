import { render, screen, waitFor, within } from '@testing-library/react';
import { StoreThemeContext } from '@/components/storefront/storeTheme';
import userEvent from '@testing-library/user-event';
import { OrderConfirmation } from '@/components/storefront/OrderConfirmation';
import { useShopper } from '@/hooks/useShopper';

// Asks the server for exchange rates; ApproximatePrice.test.tsx covers it.
jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));

jest.mock('@/hooks/useShopper');
// The panel reports each payment view it gets; this stand-in reports a paid one on request.
jest.mock('@/components/storefront/PaymentPanel', () => ({
  PaymentPanel: ({ number, orderStatus, onPayment, onDenied }: { number: string; orderStatus: string; onPayment?: (v: unknown) => void; onDenied?: () => void }) => (
    <div>
      {`Payment panel for #${number} (${orderStatus})`}
      <button type="button" onClick={() => onPayment?.({ paymentStatus: 'PAID', payable: true })}>report paid</button>
      <button type="button" onClick={() => onDenied?.()}>report denied</button>
      <button type="button" onClick={() => onPayment?.({ paymentStatus: 'UNPAID', payable: false })}>report not payable</button>
    </div>
  ),
}));
jest.mock('@/components/storefront/OrderIssuePanel', () => ({ OrderIssuePanel: ({ handle, number }: { handle: string; number: string }) => <section aria-label="Issue panel">{`Issues for ${handle} #${number}`}</section> }));
jest.mock('@/components/map/LocationMap', () => ({ LocationMap: ({ point, label }: { point: { lat: number; lng: number }; label: string }) => <div>{`${label}: ${point.lat},${point.lng}`}</div> }));
const recheck = jest.fn();
const shopper = (over: Record<string, unknown> = {}) => (useShopper as jest.Mock).mockReturnValue({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' }, error: null, signIn: jest.fn(), signOut: jest.fn(), recheck, expired: false, ...over });
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const order = (over = {}) => ({
  number: 3, status: 'PENDING', assetCode: 'XLM', total: '5.00', createdAt: '2026-11-17T00:00:00.000Z',
  name: 'Ann', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St', location: null, items: [{ name: 'Mug', unitPrice: '2.50', quantity: 2, lineTotal: '5.00' }], ...over,
});
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; recheck.mockReset().mockResolvedValue('signedIn'); shopper(); });

test('shows the order number, Pending status, lines, total, details and the payment panel', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: 'Order #3 placed' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/orders/3?store=GABC');
  const steps = screen.getByRole('list', { name: 'Order progress' });
  expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['✓Placed (done)', 'Pay (current step)', 'Fulfilled (not yet)']);
  expect(within(steps).getByText('Pay').closest('li')).toHaveAttribute('aria-current', 'step');
  expect(screen.getByRole('region', { name: 'Items' })).toHaveTextContent('Total: 5.00 XLM');
  expect(screen.getByRole('region', { name: 'Delivery' })).toHaveTextContent('12 Mango St');
  expect(screen.queryByText(/Delivery location/)).not.toBeInTheDocument();
  expect(screen.getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(screen.getByText('Payment panel for #3 (PENDING)')).toBeInTheDocument();
  expect(screen.queryByText(/Payment is not collected yet/)).not.toBeInTheDocument();
  expect(screen.getByText('12 Mango St')).toBeInTheDocument();
});

test('contact details with markup render as text', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ name: '<img src=x onerror=alert(1)>', address: '<b>1 St</b>' }) }));
  const { container } = render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(container.querySelector('img, b')).toBeNull();
});

test('a 404 shows a not-found message with a link back', async () => {
  fetchMock.mockImplementationOnce(() => json(404, { error: 'Order not found' }));
  render(<OrderConfirmation handle="GABC" number="9" />);
  expect(await screen.findByText("We couldn't find that order.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to the store' })).toHaveAttribute('href', '/s/GABC');
});

test('a signed-out shopper is asked to sign in and no order request is made', async () => {
  shopper({ status: 'signedOut', account: null });
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(screen.getByText('Sign in to see your order.')).toBeInTheDocument();
  await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
});

test('a signed-out shopper gets the Google button, which signs in when pressed', async () => {
  const signIn = jest.fn();
  shopper({ status: 'signedOut', account: null, signIn });
  render(<OrderConfirmation handle="GABC" number="3" />);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});

test('a pinned order shows the pin on a map in the Delivery card', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ location: { lat: 10.3, lng: 123.9 } }) }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByText('Delivery location: 10.3,123.9')).toBeInTheDocument();
});

test('the progress bar follows the payment the panel reports', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  await screen.findByRole('heading', { name: 'Order #3 placed' });
  await userEvent.click(screen.getByRole('button', { name: 'report paid' }));
  expect(screen.getByText('Fulfilled').closest('li')).toHaveAttribute('aria-current', 'step');
  await userEvent.click(screen.getByRole('button', { name: 'report not payable' }));
  expect(screen.getByText('Payment arranged by store')).toBeInTheDocument();
});

test('a cancelled order shows Cancelled instead of the bar', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ status: 'CANCELLED' }) }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Order #3' })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Order progress' })).not.toBeInTheDocument();
});

test("done steps use the store's colour with readable text", async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  const theme = { primaryColor: '#facc15', backgroundColor: '#ffffff', textColor: '#111827', fontFamily: 'Inter' as const };
  render(<StoreThemeContext.Provider value={theme}><OrderConfirmation handle="GABC" number="3" /></StoreThemeContext.Provider>);
  const placed = (await screen.findByText('Placed')).closest('li')!;
  expect(placed).toHaveStyle({ backgroundColor: '#facc15' });
  expect(placed.style.color).not.toBe('rgb(255, 255, 255)');
  expect(screen.getByText('Pay').closest('li')).toHaveStyle({ borderColor: '#facc15' });
});

test('a discounted order shows the subtotal, the discount and the total', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ total: '32.85', subtotal: '36.50', discount: { code: 'SUMMER10', amount: '3.65' } }) }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  const items = await screen.findByRole('region', { name: 'Items' });
  expect(items).toHaveTextContent('Subtotal 36.50 XLM');
  expect(items).toHaveTextContent('Discount (SUMMER10)−3.65 XLM');
  expect(items).toHaveTextContent('Total: 32.85 XLM');
});

test('an order without a discount shows only the total', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ subtotal: '5.00', discount: null }) }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  const items = await screen.findByRole('region', { name: 'Items' });
  expect(items).toHaveTextContent('Total: 5.00 XLM');
  expect(items).not.toHaveTextContent('Subtotal');
  expect(items).not.toHaveTextContent('Discount');
});

test('the issue panel sits after the Items and Delivery cards, before Back to the store', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  const panel = await screen.findByRole('region', { name: 'Issue panel' });
  expect(panel).toHaveTextContent('Issues for GABC #3');
  const delivery = screen.getByRole('region', { name: 'Delivery' });
  const back = screen.getByRole('link', { name: 'Back to the store' });
  expect(delivery.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(panel.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test.each([
  ['a server error', () => json(500, { error: 'x' })],
  ['a network failure', () => Promise.reject(new Error('offline'))],
])('%s is not called a missing order, and Try again loads it', async (_name, answer) => {
  fetchMock.mockImplementationOnce(answer).mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your order.");
  expect(screen.queryByText("We couldn't find that order.")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Order #3 placed' })).toBeInTheDocument();
});

test('a 404 is only called missing once the session is known to hold', async () => {
  recheck.mockResolvedValue('unknown');
  fetchMock.mockImplementationOnce(() => json(404, { error: 'Order not found' }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your order.");
});

test('a denied payment read re-checks the session', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation handle="GABC" number="3" />);
  await userEvent.click(await screen.findByRole('button', { name: 'report denied' }));
  expect(recheck).toHaveBeenCalledTimes(1);
});

test('an ended session says not to send a payment twice', () => {
  shopper({ status: 'signedOut', account: null, expired: true });
  render(<OrderConfirmation handle="GABC" number="3" />);
  expect(screen.getByRole('alert')).toHaveTextContent("Your session ended. Sign in again to see your order. If you already sent a payment, don't send it again.");
});
