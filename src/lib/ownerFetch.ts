// Browser tabs share the session cookie, so a page can still be working as one account after another tab signed
// in to a different one. Every owner request from a page names the account it is working as in this header, and
// the server refuses it when the session has moved on (requireOwner in src/lib/auth/session.ts). The header only
// narrows access: it never chooses an account.
export const ACCOUNT_HEADER = 'X-SoroCart-Account';
export const ACCOUNT_CHANGED = 'account_changed';
export const ACCOUNT_CHANGED_MESSAGE = 'You are now signed in to a different account. Reload this page to continue.';

// fetch for an owner API. `accountId` is the account that owns the draft, form or list on screen, as it was when
// that work started; never read it from the auth store at send time.
export function ownerFetch(accountId: string, url: string, init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}): Promise<Response> {
  return fetch(url, { ...init, headers: { ...init.headers, [ACCOUNT_HEADER]: accountId } });
}

// Whether an owner API's JSON body says the session now belongs to another account (409 account_changed).
export function isAccountChanged(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { code?: unknown }).code === ACCOUNT_CHANGED;
}
