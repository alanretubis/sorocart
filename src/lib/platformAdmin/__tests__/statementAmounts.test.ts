import { assetAmount, atoms, statementBalance } from '../statementAmounts';

test.each([
  '0', '0.0000001', '-0.0000001', '-1.1234567', '99999999999999999999.9999999',
])('preserves all seven asset decimals for %s', (amount) => {
  expect(assetAmount(atoms(amount))).toBe(amount);
});

test('only active payments reduce the balance', () => {
  const reversed = { amount: '0.01', reversedAt: new Date() };
  expect(statementBalance('0.125', [{ amount: '0.0249999', reversedAt: null }, reversed]))
    .toEqual({ paid: '0.0249999', due: '0.1000001', status: 'Partially paid' });
});

test('credits carry forward without creating a balance due', () => {
  expect(statementBalance('-0.125', [])).toEqual({ paid: '0', due: '0', status: 'Credit carried forward' });
});
