/** @jest-environment node */
import { orderSteps } from '@/lib/shopper/orderSteps';

type S = Parameters<typeof orderSteps>[0];
const s = (status: S['status'], paymentStatus: S['paymentStatus'], payable = true) => orderSteps({ status, paymentStatus, payable });
const states = (r: ReturnType<typeof orderSteps>) => ('steps' in r ? r.steps.map((x) => x.state) : r);

test('placed and unpaid: paying is the current step', () => {
  expect(s('PENDING', 'UNPAID')).toEqual({ cancelled: false, steps: [{ label: 'Placed', state: 'done' }, { label: 'Pay', state: 'current' }, { label: 'Fulfilled', state: 'todo' }] });
});

test('paid: fulfilment is next', () => expect(states(s('PENDING', 'PAID'))).toEqual(['done', 'done', 'current']));

test('paid and fulfilled: all done', () => expect(states(s('FULFILLED', 'PAID'))).toEqual(['done', 'done', 'done']));

test('fulfilled without payment: Pay stays not done', () => expect(states(s('FULFILLED', 'UNPAID'))).toEqual(['done', 'todo', 'done']));

test('not payable online: the middle step is arranged by the store and never marked done', () => {
  const pending = s('PENDING', 'UNPAID', false);
  expect('steps' in pending && pending.steps[1]).toEqual({ label: 'Payment arranged by store', state: 'todo' });
  expect(states(pending)).toEqual(['done', 'todo', 'current']);
  expect(states(s('FULFILLED', 'UNPAID', false))).toEqual(['done', 'todo', 'done']);
});

test('cancelled, paid or not, replaces the bar', () => {
  expect(s('CANCELLED', 'PAID')).toEqual({ cancelled: true });
  expect(s('CANCELLED', 'UNPAID')).toEqual({ cancelled: true });
});
