import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrderConfirmation } from '@/components/storefront/OrderConfirmation';
import { useShopper } from '@/hooks/useShopper';

jest.mock('@/hooks/useShopper');
jest.mock('@/components/storefront/PaymentPanel', () => ({ PaymentPanel: ({ number, orderStatus }: { number: string; orderStatus: string }) => <div>{`Payment panel for #${number} (${orderStatus})`}</div> }));
const shopper = (over: Record<string, unknown> = {}) => (useShopper as jest.Mock).mockReturnValue({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' }, error: null, signIn: jest.fn(), signOut: jest.fn(), ...over });
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const order = (over = {}) => ({
  number: 3, status: 'PENDING', assetCode: 'XLM', total: '5.00', createdAt: '2026-11-17T00:00:00.000Z',
  name: 'Ann', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St', items: [{ name: 'Mug', unitPrice: '2.50', quantity: 2, lineTotal: '5.00' }], ...over,
});
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; shopper(); });

test('shows the order number, Pending status, lines, total, details and the payment panel', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order() }));
  render(<OrderConfirmation publicKey="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: 'Order #3 placed' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/orders/3?store=GABC');
  expect(screen.getByText('Status: Pending')).toBeInTheDocument();
  expect(screen.getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(screen.getByText('Payment panel for #3 (PENDING)')).toBeInTheDocument();
  expect(screen.queryByText(/Payment is not collected yet/)).not.toBeInTheDocument();
  expect(screen.getByText('12 Mango St')).toBeInTheDocument();
});

test('contact details with markup render as text', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { order: order({ name: '<img src=x onerror=alert(1)>', address: '<b>1 St</b>' }) }));
  const { container } = render(<OrderConfirmation publicKey="GABC" number="3" />);
  expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(container.querySelector('img, b')).toBeNull();
});

test('a 404 shows a not-found message with a link back', async () => {
  fetchMock.mockImplementationOnce(() => json(404, { error: 'Order not found' }));
  render(<OrderConfirmation publicKey="GABC" number="9" />);
  expect(await screen.findByText("We couldn't find that order.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to the store' })).toHaveAttribute('href', '/store/GABC');
});

test('a signed-out shopper is asked to sign in and no order request is made', async () => {
  shopper({ status: 'signedOut', account: null });
  render(<OrderConfirmation publicKey="GABC" number="3" />);
  expect(screen.getByText('Sign in to see your order.')).toBeInTheDocument();
  await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
});

test('a signed-out shopper gets the Google button, which signs in when pressed', async () => {
  const signIn = jest.fn();
  shopper({ status: 'signedOut', account: null, signIn });
  render(<OrderConfirmation publicKey="GABC" number="3" />);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
});
