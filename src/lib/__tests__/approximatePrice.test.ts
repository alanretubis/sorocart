import { approximate } from '../approximatePrice';

const rates = { assets: { XLM: 0.115, USDC: 0.9998 }, currencies: { EUR: 1.073, BRL: 0.1729 } };

test.each([
  ['100', 'XLM', 'en-US', '$11.50'],
  ['100', 'XLM', 'en-PH', '$11.50'],
  ['100', 'XLM', 'en', '$11.50'],
  ['25', 'USDC', 'pt-BR', 'R$144.56'],
  ['10', 'USDC', 'de-DE', '€9.32'],
  ['10', 'USDC', 'es-AR', '$10.00'],
  ['0.01', 'XLM', 'en-US', 'less than $0.01'],
])('%s %s for a shopper using %s is %s', (amount, asset, language, expected) => {
  expect(approximate(amount, asset, rates, language)).toBe(expected);
});

test.each([['5', 'SHOPTOKEN'], ['0', 'XLM'], ['abc', 'XLM'], ['-1', 'XLM']])('%s %s has no approximate price', (amount, asset) => {
  expect(approximate(amount, asset, rates, 'en-US')).toBeNull();
});
