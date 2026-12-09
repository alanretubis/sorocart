import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrderHistory, itemSummary } from '@/components/storefront/OrderHistory';
import { useShopper } from '@/hooks/useShopper';
import type { OrderSummary } from '@/lib/shopper/orderStatus';

jest.mock('@/hooks/useShopper');
const recheck = jest.fn().mockResolvedValue('signedOut');
const shopper = (over: Record<string, unknown> = {}) =>
  (useShopper as jest.Mock).mockReturnValue({ status: 'signedIn', account: { name: 'Ann', email: 'a@b.co' }, error: null, isSigningIn: false, signIn: jest.fn(), signOut: jest.fn(), recheck, expired: false, ...over });
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const order = (over: Partial<OrderSummary> = {}): OrderSummary => ({
  number: 12, createdAt: '2026-11-18T01:00:00.000Z', status: 'PENDING', paymentStatus: 'UNPAID', payable: true, assetCode: 'XLM', total: '36.50',
  items: [{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }], paidTwice: false, issueBadge: null, ...over,
});
const four = [
  order(),
  order({ number: 9, paymentStatus: 'PAID', items: [{ name: 'Mug', quantity: 1 }], total: '12.00' }),
  order({ number: 7, status: 'FULFILLED', paymentStatus: 'PAID' }),
  order({ number: 5, status: 'CANCELLED', paymentStatus: 'PAID' }),
];
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; shopper(); });

const rows = () => within(screen.getByRole('list', { name: 'Your orders' })).getAllByRole('listitem');

test('lists each order, newest first, with its date, items, total, label and action', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: four, truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  expect(screen.getByRole('heading', { name: 'My orders' })).toBeInTheDocument();
  await screen.findByRole('list', { name: 'Your orders' });
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/orders?store=GABC');
  const items = rows();
  expect(items).toHaveLength(4);
  expect(items.map((li) => within(li).getByRole('heading').textContent)).toEqual(['Order #12', 'Order #9', 'Order #7', 'Order #5']);
  const first = items[0];
  expect(first).toHaveTextContent(new Date('2026-11-18T01:00:00.000Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
  expect(first).toHaveTextContent('2 × Mango jam, 1 × Bread');
  expect(first).toHaveTextContent('36.50 XLM');
  expect(first).toHaveTextContent('To pay');
  expect(within(first).getByRole('link', { name: 'Pay now for order #12' })).toHaveAttribute('href', '/store/GABC/order/12');
  expect(items[1]).toHaveTextContent('Paid, being prepared');
  expect(within(items[1]).getByRole('link', { name: 'View order #9' })).toHaveAttribute('href', '/store/GABC/order/9');
  expect(within(items[1]).queryByRole('link', { name: /Pay now/ })).not.toBeInTheDocument();
  expect(items[2]).toHaveTextContent('Fulfilled');
  expect(items[3]).toHaveTextContent('Cancelled — refund due');
});

test('filters by where the order stands, with counts, and says when a filter is empty', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: four.slice(0, 3), truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  const group = await screen.findByRole('group', { name: 'Filter orders' });
  expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['All (3)', 'To pay (1)', 'In progress (1)', 'Completed (1)', 'Cancelled (0)']);
  expect(within(group).getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(within(group).getByRole('button', { name: 'To pay (1)' }));
  expect(within(group).getByRole('button', { name: 'To pay (1)' })).toHaveAttribute('aria-pressed', 'true');
  expect(within(group).getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'false');
  expect(rows().map((li) => within(li).getByRole('heading').textContent)).toEqual(['Order #12']);
  await userEvent.click(within(group).getByRole('button', { name: 'Cancelled (0)' }));
  expect(screen.getByText('No orders here.')).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Your orders' })).not.toBeInTheDocument();
});

test('an order that is not payable online says the store arranges payment and offers View order', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order({ payable: false })], truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  await screen.findByRole('list', { name: 'Your orders' });
  expect(rows()[0]).toHaveTextContent('Payment arranged by store');
  expect(screen.getByRole('link', { name: 'View order #12' })).toBeInTheDocument();
});

test('a second payment is called out', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order({ paymentStatus: 'PAID', paidTwice: true })], truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  expect(await screen.findByText('Paid twice — contact the store')).toBeInTheDocument();
});

test('more than 100 orders says only the newest are shown', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order()], truncated: true }));
  render(<OrderHistory publicKey="GABC" />);
  expect(await screen.findByText('Showing your newest 100 orders.')).toBeInTheDocument();
});

test('no orders yet links back to the store', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [], truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  expect(await screen.findByText("You haven't placed any orders here yet.")).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to the store' })).toHaveAttribute('href', '/store/GABC');
  expect(screen.queryByRole('group', { name: 'Filter orders' })).not.toBeInTheDocument();
});

test('signed out asks to sign in and makes no request', async () => {
  const signIn = jest.fn();
  shopper({ status: 'signedOut', account: null, signIn });
  render(<OrderHistory publicKey="GABC" />);
  expect(screen.getByText('Sign in to see your orders.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(signIn).toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('a failed load shows an alert with Try again, which loads again', async () => {
  fetchMock.mockImplementationOnce(() => json(500, { error: 'boom' })).mockImplementationOnce(() => json(200, { orders: [order()], truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("Couldn't load your orders.");
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('list', { name: 'Your orders' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('a network failure is also an alert', async () => {
  fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  render(<OrderHistory publicKey="GABC" />);
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your orders.");
});

test('product names with markup render as text', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [order({ items: [{ name: '<b>x</b>', quantity: 1 }] })], truncated: false }));
  const { container } = render(<OrderHistory publicKey="GABC" />);
  expect(await screen.findByText('1 × <b>x</b>')).toBeInTheDocument();
  expect(container.querySelector('b')).toBeNull();
});

describe('itemSummary', () => {
  test('lists up to two lines', () => {
    expect(itemSummary([{ name: 'Mango jam', quantity: 2 }, { name: 'Bread', quantity: 1 }])).toBe('2 × Mango jam, 1 × Bread');
    expect(itemSummary([{ name: 'Mug', quantity: 1 }])).toBe('1 × Mug');
  });
  test('then says how many more', () => {
    expect(itemSummary([{ name: 'A', quantity: 2 }, { name: 'B', quantity: 1 }, { name: 'C', quantity: 1 }, { name: 'D', quantity: 3 }])).toBe('2 × A, 1 × B and 2 more');
  });
});

test('an issue badge shows on its own row, and rows without one show none', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { orders: [
    order({ number: 12, issueBadge: 'Issue open' }),
    order({ number: 9, issueBadge: 'Issue · new reply' }),
    order({ number: 7, issueBadge: 'Issue · awaiting your answer' }),
    order({ number: 5 }),
  ], truncated: false }));
  render(<OrderHistory publicKey="GABC" />);
  await screen.findByRole('list', { name: 'Your orders' });
  const items = rows();
  expect(within(items[0]).getByText('Issue open')).toBeInTheDocument();
  expect(within(items[1]).getByText('Issue · new reply')).toBeInTheDocument();
  expect(within(items[2]).getByText('Issue · awaiting your answer')).toBeInTheDocument();
  expect(items[3]).not.toHaveTextContent('Issue');
});

test('a 401 re-checks the session, and an ended session is explained', async () => {
  shopper();
  fetchMock.mockImplementationOnce(() => json(401, { error: 'Sign in to see your orders.' }));
  const { rerender } = render(<OrderHistory publicKey="GABC" />);
  await waitFor(() => expect(recheck).toHaveBeenCalled());
  shopper({ status: 'signedOut', account: null, expired: true });
  rerender(<OrderHistory publicKey="GABC" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Your session ended. Sign in again to see your orders.');
});
