// Direct-handler data tests still run the real guard against a mocked session row.
export const TEST_SESSION_TOKEN = 'a'.repeat(64);
export function ownerRequest(url: string | URL, init: RequestInit = {}) {
  return new Request(url, { ...init, headers: { Origin: 'http://localhost', Cookie: `sorocart-session=${TEST_SESSION_TOKEN}`, ...init.headers } });
}
