import { expect, test } from '@playwright/test';
import { assertTestDatabaseUrl } from './test-db-url';

const BASE = 'postgresql://postgres:postgres@localhost:5432';

test.describe('assertTestDatabaseUrl', () => {
  test('accepts sorocart_test, with or without a query string', () => {
    const url = `${BASE}/sorocart_test?schema=public`;
    expect(assertTestDatabaseUrl(url)).toBe(url);
    expect(assertTestDatabaseUrl(`${BASE}/sorocart_test`)).toBe(`${BASE}/sorocart_test`);
  });

  test('refuses the development database and look-alikes', () => {
    for (const url of [
      `${BASE}/sorocart`,
      `${BASE}/sorocart?schema=public`,
      `${BASE}/xsorocart_test`,
      `${BASE}/sorocart_test2`,
      `${BASE}/sorocart_test/`,
      `${BASE}/`,
      BASE,
      '',
      'not a url',
    ]) {
      expect(() => assertTestDatabaseUrl(url), url).toThrow(/sorocart_test/);
    }
  });

  test('passwords containing / or ? fail closed unless both parsers agree', () => {
    // '?' in the password cuts the URL short: refused.
    expect(() => assertTestDatabaseUrl('postgresql://u:p?x@localhost:5432/sorocart_test')).toThrow();
    // '/' in the password with the dev database behind it: refused.
    expect(() => assertTestDatabaseUrl('postgresql://u:p/sorocart_test@localhost:5432/sorocart')).toThrow();
    // Ambiguous: simple rule says sorocart_test, URL parser disagrees: refused.
    expect(() => assertTestDatabaseUrl('postgresql://u:/sorocart_test?@localhost:5432/sorocart')).toThrow();
    // A '/' in the password is ambiguous, so it is refused even when the db is right.
    expect(() => assertTestDatabaseUrl('postgresql://u:p/w@localhost:5432/sorocart_test')).toThrow();
  });
});
