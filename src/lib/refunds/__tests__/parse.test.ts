/** @jest-environment node */
import { parseRefundAmount, parseRefundHash } from '../parse';

test('normalizes hex hashes without accepting whitespace or non-hex data', () => {
  expect(parseRefundHash('AB'.repeat(32))).toBe('ab'.repeat(32));
  for (const input of [null, 2, 'f'.repeat(63), 'z'.repeat(64), ` ${'a'.repeat(64)}`]) expect(() => parseRefundHash(input)).toThrow();
});
test('keeps exact Stellar decimal precision', () => {
  expect(parseRefundAmount('0.0000001').toFixed(7)).toBe('0.0000001');
  expect(parseRefundAmount('1234567890123.1234567').toFixed(7)).toBe('1234567890123.1234567');
});
test.each([0, null, '', '0', '0.0000000', '-1', '+1', '1e2', 'NaN', 'Infinity', '01', '1.', '.1', '1.12345678', '12345678901234', ' 1'])('refuses invalid amount %p', (input) => {
  expect(() => parseRefundAmount(input)).toThrow();
});
