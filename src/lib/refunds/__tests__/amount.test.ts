import { isTransactionHash, refundAmountProblem } from '../amount';

test.each(['0.0000001', '5', '14.9999999', '15', '15.00'])('%s can be refunded from 15.00', (value) => {
  expect(refundAmountProblem(value, '15.00', 'XLM')).toBeNull();
});
test.each(['', '0', '0.00', '-1', '1e1', '1,5', '1.00000001', '15.0000001', '016', ' 5'])('%p is refused', (value) => {
  expect(refundAmountProblem(value, '15.00', 'XLM')).not.toBeNull();
});
test('a transaction hash is 64 hexadecimal characters', () => {
  expect(isTransactionHash('aB'.repeat(32))).toBe(true);
  expect(isTransactionHash('ab'.repeat(31))).toBe(false);
  expect(isTransactionHash('zz'.repeat(32))).toBe(false);
});
