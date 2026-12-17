import { orderLabel } from '@/lib/shopper/orderStatus';
import { heldView, type HeldRow, type HeldState } from '../view';

const row = (over: Partial<HeldRow>): HeldRow => ({ status: 'HELD', intent: null, contractId: 'C1', releaseAfter: new Date('2026-12-31T00:00:00Z'), payoutTxHash: 'abc', ...over });

test.each<[Partial<HeldRow>, object]>([
  [{}, { state: 'HELD', releaseAfter: '2026-12-31T00:00:00.000Z', payoutTxHash: null }],
  [{ intent: 'RELEASE' }, { state: 'SENDING_TO_STORE', releaseAfter: null, payoutTxHash: null }],
  [{ intent: 'REFUND' }, { state: 'SENDING_BACK', releaseAfter: null, payoutTxHash: null }],
  [{ status: 'RELEASED', intent: 'RELEASE' }, { state: 'RELEASED', releaseAfter: null, payoutTxHash: 'abc' }],
  [{ status: 'REFUNDED', intent: 'REFUND' }, { state: 'REFUNDED', releaseAfter: null, payoutTxHash: 'abc' }],
])('%j is shown as it stands', (over, expected) => { expect(heldView(row(over))).toMatchObject(expected); });

test('an order without a held payment has no view', () => { expect(heldView(null)).toBeNull(); });

test.each<[HeldState, 'PENDING' | 'FULFILLED' | 'CANCELLED', string]>([
  ['HELD', 'PENDING', 'Paid, being prepared'], ['HELD', 'FULFILLED', 'Confirm delivery'], ['RELEASED', 'FULFILLED', 'Fulfilled'],
  ['SENDING_BACK', 'CANCELLED', 'Refund on its way'], ['REFUNDED', 'CANCELLED', 'Cancelled and refunded'], ['REFUNDED', 'FULFILLED', 'Refunded'],
])('a %s payment on a %s order is listed as "%s: %s"', (held, status, label) => {
  expect(orderLabel({ status, paymentStatus: 'PAID', payable: true, held }).label).toBe(label);
});
