import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { OrdersPanel } from '@/components/builder/OrdersPanel';
import type { OwnerOrderView } from '@/lib/ownerOrders';

jest.mock('sonner', () => ({ toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }) }));
jest.mock('@/components/map/LocationMap', () => ({ LocationMap: ({ point, label }: { point: { lat: number; lng: number }; label: string }) => <div>{`${label}: ${point.lat},${point.lng}`}</div> }));

const order = (number: number, status: OwnerOrderView['status'] = 'PENDING', over: Partial<OwnerOrderView> = {}): OwnerOrderView => ({
  number, status, createdAt: '2026-11-17T01:00:00.000Z', assetCode: 'XLM', total: '5.00', subtotal: '5.00', discount: null, name: `Shopper ${number}`, email: `s${number}@example.com`,
  phone: '+63 917 123 4567', address: '12 Mango St\nCebu City', location: null, extraTxHashes: [],
  payable: false, paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, issue: null, items: [{ name: 'Mug', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' }], ...over,
});
const setup = (orders: OwnerOrderView[], over: Record<string, unknown> = {}) => {
  const props = { orders, isLoading: false, truncated: false, onFulfill: jest.fn().mockResolvedValue(undefined), onCancel: jest.fn().mockResolvedValue(undefined), ...over };
  render(<OrdersPanel {...props} />);
  return props;
};
beforeEach(() => jest.clearAllMocks());
const openDetails = (number: number) => fireEvent.click(screen.getByRole('button', { name: `View order #${number}` }));

test('lists orders in the order given with items, total, status and contact details as text', () => {
  setup([order(2), order(1, 'FULFILLED')]);
  openDetails(2);
  const cards = screen.getAllByRole('article');
  expect(cards).toHaveLength(2);
  expect(within(cards[0]).getByRole('heading', { name: 'Order #2' })).toBeInTheDocument();
  expect(within(cards[0]).getByText('Pending')).toBeInTheDocument();
  expect(within(cards[1]).getByText('Fulfilled')).toBeInTheDocument();
  expect(within(cards[0]).getByText('2 × Mug — 5.00 XLM')).toBeInTheDocument();
  expect(within(cards[0]).getByText('Total: 5.00 XLM')).toBeInTheDocument();
  expect(within(cards[0]).getByText('s2@example.com')).toBeInTheDocument();
  expect(within(cards[0]).getByText('+63 917 123 4567')).toBeInTheDocument();
  expect(within(cards[0]).getByText(/12 Mango St/)).toBeInTheDocument();
});

test('markup in contact details renders literally', () => {
  const { container } = render(<OrdersPanel orders={[order(1, 'PENDING', { name: '<img src=x onerror=alert(1)>', address: '<b>1 St</b>' })]} isLoading={false} truncated={false} onFulfill={jest.fn()} onCancel={jest.fn()} />);
  openDetails(1);
  expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(screen.getByText('<b>1 St</b>')).toBeInTheDocument();
  expect(container.querySelector('img, b')).toBeNull();
});

test('the filter narrows the list and shows counts', async () => {
  setup([order(3), order(2, 'FULFILLED'), order(1, 'CANCELLED')]);
  expect(screen.getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Pending (1)' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Fulfilled (1)' }));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Order #2' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancelled (1)' }));
  expect(screen.getByRole('heading', { name: 'Order #1' })).toBeInTheDocument();
});

test('only pending orders have actions', () => {
  setup([order(2), order(1, 'FULFILLED'), order(3, 'CANCELLED')]);
  openDetails(2);
  expect(screen.getAllByRole('button', { name: /^Mark fulfilled: order #\d+$/ })).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: /^Cancel order #\d+$/ })).toHaveLength(1);
});

test('Mark fulfilled calls onFulfill and shows a toast', async () => {
  const props = setup([order(2)]);
  openDetails(2);
  await userEvent.click(screen.getByRole('button', { name: 'Mark fulfilled: order #2' }));
  expect(props.onFulfill).toHaveBeenCalledWith(2);
  expect(toast.success).toHaveBeenCalledWith('Order #2 fulfilled');
});

test('Cancel asks first; confirming cancels and keeping does nothing', async () => {
  const props = setup([order(2)]);
  openDetails(2);
  await userEvent.click(screen.getByRole('button', { name: 'Cancel order #2' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Cancel order #2?' });
  expect(dialog).toHaveTextContent('The items go back into stock.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep order' }));
  expect(props.onCancel).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel order #2' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel order' }));
  expect(props.onCancel).toHaveBeenCalledWith(2);
  expect(toast.success).toHaveBeenCalledWith('Order #2 cancelled');
});

test('cancelling a paid order says the refund is still owed, unless it was already returned', async () => {
  const payments = (state: 'NONE' | 'PARTIAL' | 'FULL', remaining: string) => ({ payments: [{ hash: 'h1', kind: 'PRIMARY' as const, originalAmount: '5.00', refunded: '0.00', remaining, state }], records: [] });
  const paid = { payable: true, paymentStatus: 'PAID' as const, paidTxHash: 'h1' };
  setup([order(3, 'PENDING', paid), order(2, 'PENDING', { ...paid, refunds: payments('PARTIAL', '3.00') }), order(1, 'PENDING', { ...paid, refunds: payments('FULL', '0.00') })]);
  const says = async (number: number) => {
    openDetails(number);
    await userEvent.click(screen.getByRole('button', { name: `Cancel order #${number}` }));
    const text = screen.getByRole('alertdialog').textContent;
    await userEvent.click(screen.getByRole('button', { name: 'Keep order' }));
    return text;
  };
  expect(await says(3)).toContain('cancelling does not refund them. You will still owe 5.00 XLM');
  expect(await says(2)).toContain('You will still owe 3.00 XLM');
  expect(await says(1)).not.toContain('owe');
});

test('a failed action shows the message in an alert and keeps the order', async () => {
  const props = setup([order(2)], { onFulfill: jest.fn().mockRejectedValue(new Error('Only pending orders can be changed.')) });
  openDetails(2);
  await userEvent.click(screen.getByRole('button', { name: 'Mark fulfilled: order #2' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only pending orders can be changed.');
  expect(props.onFulfill).toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Order #2' })).toBeInTheDocument();
});

test('empty, loading, filtered-empty and truncated states', async () => {
  const { unmount } = render(<OrdersPanel orders={[]} isLoading={false} truncated={false} onFulfill={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByText('No orders yet.')).toBeInTheDocument();
  unmount();
  const loading = render(<OrdersPanel orders={[]} isLoading truncated={false} onFulfill={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading orders');
  loading.unmount();
  render(<OrdersPanel orders={[order(1)]} isLoading={false} truncated onFulfill={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByText('Showing the newest 200 orders.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Fulfilled (0)' }));
  expect(screen.getByText('No fulfilled orders.')).toBeInTheDocument();
});

describe('payment on the owner list', () => {
  test('a payable unpaid order shows Unpaid, and a paid one shows Paid with the hash and time', () => {
    setup([
      order(2, 'PENDING', { payable: true, paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', paidTxHash: 'abc123hash' }),
      order(1, 'PENDING', { payable: true }),
    ]);
    openDetails(2);
    const [paid, unpaid] = screen.getAllByRole('article');
    expect(within(paid).getByText('Paid')).toBeInTheDocument();
    expect(within(paid).getByText(/abc123hash/)).toBeInTheDocument();
    expect(within(unpaid).getByText('Unpaid')).toBeInTheDocument();
  });
  test('an order that cannot be paid on the network shows no payment badge', () => {
    setup([order(1, 'PENDING', { payable: false })]);
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.queryByText('Unpaid')).not.toBeInTheDocument();
    expect(screen.getByText('Payment arranged with the store.')).toBeInTheDocument();
  });
  test('a cancelled order that is paid shows the refund warning', () => {
    setup([order(1, 'CANCELLED', { payable: true, paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', paidTxHash: 'abc123hash' })]);
    expect(screen.getByText('Cancelled but paid. Refund the shopper.')).toBeInTheDocument();
  });
  test('a cancelled unpaid order shows no refund warning', () => {
    setup([order(1, 'CANCELLED', { payable: true })]);
    expect(screen.queryByText(/Refund the shopper/)).not.toBeInTheDocument();
  });
});

describe('delivery pin', () => {
  test('a pinned order links to OpenStreetMap and shows its map only on request', async () => {
    setup([order(2, 'PENDING', { location: { lat: 10.3, lng: 123.9 } }), order(1)]);
    openDetails(2);
    const pinned = screen.getByRole('article', { name: 'Order #2' });
    expect(within(pinned).getByRole('link', { name: 'Open in OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=10.3&mlon=123.9#map=17/10.3/123.9');
    const show = within(pinned).getByRole('button', { name: 'Show map' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Delivery location for order #2/)).not.toBeInTheDocument();
    await userEvent.click(show);
    expect(within(pinned).getByText('Delivery location for order #2: 10.3,123.9')).toBeInTheDocument();
    const hide = within(pinned).getByRole('button', { name: 'Hide map' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(hide.getAttribute('aria-controls')!)).not.toBeNull();
    await userEvent.click(hide);
    expect(screen.queryByText(/Delivery location for order #2/)).not.toBeInTheDocument();
    const plain = screen.getByRole('article', { name: 'Order #1' });
    expect(within(plain).queryByRole('button', { name: 'Show map' })).not.toBeInTheDocument();
    expect(within(plain).queryByRole('link', { name: 'Open in OpenStreetMap' })).not.toBeInTheDocument();
  });

  test('an order paid more than once says a refund is due, with a link per extra payment', () => {
    setup([order(3, 'PENDING', { payable: true, paymentStatus: 'PAID', paidTxHash: 'p1', extraTxHashes: ['e1'] }), order(2, 'PENDING', { payable: true, paymentStatus: 'PAID', paidTxHash: 'p2', extraTxHashes: ['e2', 'e3'] }), order(1)]);
    const once = screen.getByRole('article', { name: 'Order #3' });
    expect(within(once).getByText('Paid more than once — refund due')).toBeInTheDocument();
    expect(within(once).getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', 'https://stellar.expert/explorer/testnet/tx/e1');
    const twice = screen.getByRole('article', { name: 'Order #2' });
    expect(within(twice).getAllByRole('link', { name: /View transaction \d/ }).map((a) => a.getAttribute('href'))).toEqual([
      'https://stellar.expert/explorer/testnet/tx/e2', 'https://stellar.expert/explorer/testnet/tx/e3',
    ]);
    expect(within(screen.getByRole('article', { name: 'Order #1' })).queryByText(/Paid more than once/)).not.toBeInTheDocument();
  });
});

test('a discounted order shows the subtotal, the discount and the total; one without shows only the total', () => {
  setup([order(2, 'PENDING', { total: '32.85', subtotal: '36.50', discount: { code: 'SUMMER10', amount: '3.65' } }), order(1)]);
  openDetails(2);
  const [discounted, plain] = screen.getAllByRole('article');
  expect(discounted).toHaveTextContent('Subtotal 36.50 XLM');
  expect(discounted).toHaveTextContent('Discount (SUMMER10)−3.65 XLM');
  expect(within(discounted).getByText('Total: 32.85 XLM')).toBeInTheDocument();
  expect(plain).not.toHaveTextContent('Subtotal');
  expect(plain).not.toHaveTextContent('Discount');
});

describe('issues', () => {
  const withIssue = (number: number, status: 'OPEN' | 'PROPOSED' | 'CLOSED', unread = false) =>
    order(number, 'PENDING', { issue: { status, closeReason: status === 'CLOSED' ? 'CONFIRMED' : null, reason: 'NOT_ARRIVED', unread } });

  test('Issues (k) comes after the status filters and narrows to orders with a non-closed issue', async () => {
    setup([withIssue(4, 'CLOSED'), withIssue(3, 'OPEN'), order(2), order(1, 'FULFILLED')]);
    const filters = within(screen.getByRole('group', { name: 'Filter orders' })).getAllByRole('button').map((b) => b.textContent);
    expect(filters).toEqual(['All (4)', 'Pending (3)', 'Fulfilled (1)', 'Cancelled (0)', 'Issues (1)']);
    await userEvent.click(screen.getByRole('button', { name: 'Issues (1)' }));
    expect(screen.getByRole('button', { name: 'Issues (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Order #3' })).toBeInTheDocument();
  });

  test('a proposed issue counts as open', () => {
    setup([withIssue(2, 'PROPOSED'), order(1)]);
    expect(screen.getByRole('button', { name: 'Issues (1)' })).toBeInTheDocument();
  });

  test('with no open issues the Issues filter says so', async () => {
    setup([order(1)]);
    await userEvent.click(screen.getByRole('button', { name: 'Issues (0)' }));
    expect(screen.getByText('No orders with an open issue.')).toBeInTheDocument();
  });

  test('initialFilter ISSUES starts on Issues', () => {
    setup([withIssue(2, 'OPEN'), order(1)], { initialFilter: 'ISSUES' });
    expect(screen.getByRole('button', { name: 'Issues (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  test('a card with an issue has the Issue section with its marker; one without has none', () => {
    setup([withIssue(2, 'OPEN', true), order(1)]);
    openDetails(2);
    const card = screen.getByRole('article', { name: 'Order #2' });
    expect(within(card).getByRole('heading', { level: 3, name: 'Issue' })).toBeInTheDocument();
    expect(within(card).getByText("Didn't arrive · Open")).toBeInTheDocument();
    expect(within(card).getByText('New message')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Order #1' })).queryByRole('heading', { name: 'Issue' })).not.toBeInTheDocument();
  });
});

test('a paid order with an issue keeps one refund section and one issue section when the order updates', () => {
  // The refund form and the issue section are siblings; a shared React key would let an update duplicate one of them.
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const paidWithIssue = (unread: boolean) => order(1, 'PENDING', { payable: true, paymentStatus: 'PAID', paidTxHash: 'h1', issue: { status: 'CLOSED', closeReason: 'CONFIRMED', reason: 'REFUND', unread } });
    const props = { orders: [paidWithIssue(true)], isLoading: false, truncated: false, onFulfill: jest.fn().mockResolvedValue(undefined), onCancel: jest.fn().mockResolvedValue(undefined) };
    const { rerender } = render(<OrdersPanel {...props} />);
    openDetails(1);
    rerender(<OrdersPanel {...props} orders={[paidWithIssue(false)]} />);
    const card = screen.getByRole('article', { name: 'Order #1' });
    expect(within(card).getAllByRole('button', { name: 'Record a refund' })).toHaveLength(1);
    expect(within(card).getAllByRole('heading', { level: 3, name: 'Issue' })).toHaveLength(1);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
  } finally {
    errors.mockRestore();
  }
});

test('a duplicate payment reported after a refund was recorded can be chosen', async () => {
  const user = userEvent.setup();
  const pay = (hash: string, kind: 'PRIMARY' | 'DUPLICATE') => ({ hash, kind, originalAmount: '5.00', refunded: '0.00', remaining: '5.00', state: 'NONE' as const });
  const primary = pay('a'.repeat(64), 'PRIMARY'); const extra = pay('b'.repeat(64), 'DUPLICATE');
  const recorded = { payments: [{ ...primary, refunded: '1.00', remaining: '4.00', state: 'PARTIAL' as const }], records: [{ id: 'r', originalPaymentTxHash: primary.hash, refundTxHash: 'c'.repeat(64), amount: '1.00', assetCode: 'XLM', refundedAt: '2026-11-23T00:00:00.000Z' }] };
  const details = { originalPaymentTxHash: primary.hash, originalAmount: '5.00', refunded: '0.00', remaining: '5.00', assetCode: 'XLM', assetIssuer: null, fromAddress: 'm', toAddress: 'b', memo: 'SC' };
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ details }) }).mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ refunds: recorded }) });
  const paid = (refunds: OwnerOrderView['refunds'], extraTxHashes: string[] = []) => [order(1, 'PENDING', { payable: true, paymentStatus: 'PAID', paidTxHash: primary.hash, extraTxHashes, refunds })];
  const props = { isLoading: false, truncated: false, onFulfill: jest.fn(), onCancel: jest.fn(), publicKey: 'owner' };
  const view = render(<OrdersPanel {...props} orders={paid({ payments: [primary], records: [] })} />);
  openDetails(1);
  await userEvent.click(screen.getByRole('button', { name: 'Record a refund' }));
  await userEvent.click(screen.getByRole('button', { name: 'Prepare refund details' }));
  await userEvent.type(await screen.findByLabelText('Refund amount (XLM)'), '1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue to wallet checklist' }));
  await user.click(screen.getByLabelText('Refund transaction hash (after sending)'));
  await user.paste('c'.repeat(64));
  await userEvent.click(screen.getByRole('button', { name: 'Verify and record refund' }));
  expect(await screen.findByText(/Partially refunded: 1.00 of 5.00/)).toBeInTheDocument();
  // Both a fresh answer with the same records and an older one without them keep the new payment.
  for (const server of [{ ...recorded, payments: [...recorded.payments, extra] }, { payments: [primary, extra], records: [] }]) {
    view.rerender(<OrdersPanel {...props} orders={paid(server, [extra.hash])} />);
    expect(screen.getByText(/Partially refunded: 1.00 of 5.00/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Payment to refund' }), { key: 'ArrowDown' });
    expect(await screen.findByRole('option', { name: `Duplicate payment ${extra.hash.slice(0, 8)}` })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
  }
});
