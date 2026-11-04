export const TEST_DATABASE_NAME = 'sorocart_test';
export const DEFAULT_TEST_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/sorocart_test?schema=public';


/**
 * Returns `url` unchanged if it points at exactly the `sorocart_test` database,
 * otherwise throws. Same rule as scripts/test-db.sh (strip the query string at
 * the first `?`, take the last `/` segment, compare exactly), plus a check that
 * the WHATWG URL parser agrees and that no `/` follows the first `?`. Anything ambiguous, such as a `/` or `?` inside a password, is refused.
 */
export function assertTestDatabaseUrl(url: string): string {
  const refuse = (why: string): never => {
    throw new Error(
      `Refusing to use database URL: ${why}. Browser tests write data and may only target ` +
        `the "${TEST_DATABASE_NAME}" database (check E2E_DATABASE_URL).`,
    );
  };

  if (!url) return refuse('it is empty');

  const withoutQuery = url.split('?')[0];
  const name = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1);
  if (name !== TEST_DATABASE_NAME) return refuse(`database name is "${name}"`);

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse('it is not a valid URL');
  }
  if (parsed.pathname !== `/${TEST_DATABASE_NAME}` || !parsed.hostname) {
    return refuse('the URL is ambiguous (check for "/" or "?" in the credentials)');
  }
  // A '/' after the first '?' means the '?' was not the start of a plain query string.
  const q = url.indexOf('?');
  if (q !== -1 && url.indexOf('/', q) !== -1) {
    return refuse('a "/" appears after a "?" (ambiguous credentials or query)');
  }
  return url;
}

/** The guarded URL every e2e consumer (config, db helper) uses: E2E_DATABASE_URL or the default. */
export function resolveTestDatabaseUrl(): string {
  return assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
}
