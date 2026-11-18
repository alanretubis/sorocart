export type StepState = 'done' | 'current' | 'todo';
export type StepLabel = 'Placed' | 'Pay' | 'Payment arranged by store' | 'Fulfilled';
export type OrderSteps = { cancelled: true } | { cancelled: false; steps: { label: StepLabel; state: StepState }[] };

// The shopper's progress bar, from the order status and the payment status, which change separately (an
// owner may fulfil an order that was never paid online, or one the store takes payment for itself).
export function orderSteps(input: { status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; paymentStatus: 'UNPAID' | 'PAID'; payable: boolean }): OrderSteps {
  if (input.status === 'CANCELLED') return { cancelled: true };
  const paid = input.paymentStatus === 'PAID';
  const fulfilled = input.status === 'FULFILLED';
  const payOnline = input.payable || paid;
  const pay: StepState = paid ? 'done' : payOnline && !fulfilled ? 'current' : 'todo';
  const fulfil: StepState = fulfilled ? 'done' : pay === 'current' ? 'todo' : 'current';
  return {
    cancelled: false,
    steps: [
      { label: 'Placed', state: 'done' },
      { label: payOnline ? 'Pay' : 'Payment arranged by store', state: pay },
      { label: 'Fulfilled', state: fulfil },
    ],
  };
}
