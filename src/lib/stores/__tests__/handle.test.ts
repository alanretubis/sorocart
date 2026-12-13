import { slugifyHandle, validateHandle } from '../handle';

test('accepts and normalizes', () => expect(validateHandle(' Cedar-Goods ')).toEqual({ ok: true, handle: 'cedar-goods' }));
test.each(['ab', 'a'.repeat(64), '-cedar', 'cedar-', 'cedar_goods', 'café', 'admin', 'SoroCart'])('rejects %p', (h) =>
  expect(validateHandle(h).ok).toBe(false));
test('rejects non-string input with the format error', () => {
  expect(validateHandle(42)).toEqual({
    ok: false,
    error: 'Use 3 to 63 lowercase letters, numbers or hyphens, not starting or ending with a hyphen.',
  });
});
test('reserved handles give the reserved error', () => {
  expect(validateHandle('admin')).toEqual({ ok: false, error: 'That handle is reserved.' });
});
test('accepts 3 and 63 characters', () => { expect(validateHandle('abc').ok).toBe(true); expect(validateHandle('a'.repeat(63)).ok).toBe(true); });
test('slugifies names', () => {
  expect(slugifyHandle('Café & Co. — Manila')).toBe('cafe-co-manila');
  expect(slugifyHandle('  ')).toBe('my-store');
  expect(slugifyHandle('—')).toBe('my-store');
  expect(slugifyHandle('A')).toBe('a-store');
  expect(slugifyHandle('Admin')).toBe('admin-store');
  expect(slugifyHandle('x'.repeat(80))).toHaveLength(63);
});
test('every slugified result passes validateHandle', () => {
  for (const name of ['Admin', 'A', '  ', '—', 'x'.repeat(80), 'a'.repeat(62) + ' b', 'Café & Co. — Manila']) {
    const slug = slugifyHandle(name);
    expect(validateHandle(slug)).toEqual({ ok: true, handle: slug });
  }
});
