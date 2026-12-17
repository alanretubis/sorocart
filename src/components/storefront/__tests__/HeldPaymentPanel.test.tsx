import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HeldPaymentPanel } from '@/components/storefront/HeldPaymentPanel';
import { acceptDelivery, HeldPaymentError, payIntoHolding } from '@/lib/escrow/browser';
import type { HeldView } from '@/lib/escrow/view';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';

jest.mock('@/components/storefront/ApproximatePrice', () => ({ ApproximatePrice: () => null }));
jest.mock('@/lib/escrow/browser', () => ({ ...jest.requireActual('@/lib/escrow/browser'), payIntoHolding: jest.fn(), acceptDelivery: jest.fn() }));

const onPayment = jest.fn(), onReload = jest.fn();
beforeEach(() => jest.clearAllMocks());
const show = (held: Partial<HeldView>, { orderStatus = 'PENDING', payable = true } = {}) => render(
  <HeldPaymentPanel handle="shop" number="1" orderStatus={orderStatus} onPayment={onPayment} onReload={onReload}
    payment={{ payable, amount: '4.00', assetCode: 'USDC', txHash: 'aa', held: { state: 'WAITING', contractId: null, releaseAfter: null, payoutTxHash: null, ...held } } as OrderPaymentView} />,
);

test('before paying, the shopper reads that the money is held and what a refund costs', async () => {
  (payIntoHolding as jest.Mock).mockResolvedValue({ paymentStatus: 'PAID' });
  show({});
  expect(screen.getByText('Your payment is held until your order arrives.')).toBeInTheDocument();
  expect(screen.getByText('If the order is cancelled, you are refunded, minus a 0.3% service fee.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Pay with wallet' }));
  expect(onPayment).toHaveBeenCalledWith({ paymentStatus: 'PAID' });
});

test.each([[{ orderStatus: 'CANCELLED' }, /cancelled. There is nothing to pay/], [{ payable: false }, /isn't available right now/]])('%j cannot be paid', (over, text) => {
  show({}, over);
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('a held payment warns before accepting, and a failure is shown without losing the button', async () => {
  (acceptDelivery as jest.Mock).mockRejectedValueOnce(new HeldPaymentError('You cancelled in Varial. Nothing was sent.')).mockResolvedValueOnce(null);
  show({ state: 'HELD', releaseAfter: '2026-12-31T12:00:00Z' });
  expect(screen.getByText(/It pays the store and can't be undone/)).toBeInTheDocument();
  expect(screen.getByText(/the store is paid on .*2026/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'I received my order' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled in Varial.');
  await userEvent.click(screen.getByRole('button', { name: 'I received my order' }));
  expect(onReload).toHaveBeenCalledTimes(1);
});

test.each<[HeldView['state'], string, string | null]>([
  ['SENDING_TO_STORE', 'Thank you! The store is being paid…', null], ['SENDING_BACK', 'Your refund is on its way…', null],
  ['RELEASED', 'The store has been paid. Thank you!', 'View the payment to the store'], ['REFUNDED', 'Your payment was refunded, minus the 0.3% service fee.', 'View your refund'],
])('%s says so and offers nothing to sign', (state, text, link) => {
  show({ state, payoutTxHash: link && 'bb' });
  expect(screen.getByRole('status')).toHaveTextContent(text);
  if (link) expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', expect.stringContaining('bb'));
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
