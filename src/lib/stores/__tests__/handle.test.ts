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

// A handle shaped like a Stellar wallet would be read as a wallet in /s/{value} and store= (R3), so it is reserved.
const WALLET_SHAPED = `g${'abcdefgh234567'.repeat(4).slice(0, 55)}`;

test('a wallet-shaped handle is reserved, in any case as typed', () => {
  expect(WALLET_SHAPED).toHaveLength(56);
  expect(validateHandle(WALLET_SHAPED)).toEqual({ ok: false, error: 'That handle is reserved.' });
  expect(validateHandle(` ${WALLET_SHAPED.toUpperCase()} `)).toEqual({ ok: false, error: 'That handle is reserved.' });
});

test('handles that only look close to a wallet are allowed', () => {
  expect(validateHandle(`${WALLET_SHAPED}x`)).toMatchObject({ ok: true }); // 57 characters
  expect(validateHandle(WALLET_SHAPED.slice(0, 55))).toMatchObject({ ok: true }); // 55 characters
  expect(validateHandle(`g${'1'.repeat(55)}`)).toMatchObject({ ok: true }); // 1 is not in the wallet alphabet
  expect(validateHandle(`h${WALLET_SHAPED.slice(1)}`)).toMatchObject({ ok: true });
});

test('a store name that slugifies to a wallet shape gets the -store suffix', () => {
  const slug = slugifyHandle(WALLET_SHAPED.toUpperCase());
  expect(slug).toBe(`${WALLET_SHAPED}-store`);
  expect(validateHandle(slug)).toEqual({ ok: true, handle: slug });
});
