import { shortAddress } from '@/lib/shortAddress';

const KEY = 'GABCDE' + 'X'.repeat(44) + 'UVWXYZ';

test('returns a short key unchanged', () => {
  expect(shortAddress('GABC')).toBe('GABC');
  expect(shortAddress('A'.repeat(15))).toBe('A'.repeat(15));
});

test('shortens a 56-character key with a real ellipsis', () => {
  expect(KEY).toHaveLength(56);
  expect(shortAddress(KEY)).toBe('GABCDE…UVWXYZ');
});

test('honours a custom edge', () => {
  expect(shortAddress(KEY, 4)).toBe('GABC…WXYZ');
});

test('never returns something longer than the input', () => {
  for (const len of [0, 1, 10, 14, 15, 16, 17, 56]) {
    const key = 'K'.repeat(len);
    expect(shortAddress(key).length).toBeLessThanOrEqual(key.length);
  }
});
