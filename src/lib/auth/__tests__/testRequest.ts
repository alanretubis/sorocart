import type { Owner } from '@/lib/auth/ownerSession';

// Direct-handler data tests still run the real guard against a mocked session row.
export const TEST_SESSION_TOKEN = 'a'.repeat(64);
export function ownerRequest(url: string | URL, init: RequestInit = {}) {
  return new Request(url, { ...init, headers: { Origin: 'http://localhost', Cookie: `sorocart-session=${TEST_SESSION_TOKEN}`, ...init.headers } });
}

// The row `getOwner` reads for an owner (prisma.ownerSession.findFirst), live for another minute.
export function ownerSessionRow(owner: Partial<Owner> = {}) {
  const { userId = 'OWNER', wallet = userId, email = null, method = 'WALLET' } = owner;
  return { userId, method, expiresAt: new Date(Date.now() + 60_000), user: { publicKey: wallet, email } };
}

type OwnerSpec = Partial<Owner> | null;

// Signs the test request in as `owner` (defaults: account 'OWNER' whose wallet is also 'OWNER', method WALLET),
// or out with null. A function is read on every lookup, so a test can switch owners between calls.
export function mockOwner(db: { ownerSession: { findFirst: unknown } }, owner: OwnerSpec | (() => OwnerSpec) = {}) {
  const read = typeof owner === 'function' ? owner : () => owner;
  (db.ownerSession.findFirst as jest.Mock).mockImplementation(async () => {
    const current = read();
    return current === null ? null : ownerSessionRow(current);
  });
}
