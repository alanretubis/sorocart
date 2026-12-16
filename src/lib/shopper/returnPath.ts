import { storefrontPath } from '@/lib/stores/paths';

const MAX_LENGTH = 200;

// Where to send the shopper after sign-in. Only a path inside the same store is
// kept, so the return value can never become an open redirect.
export function safeReturnPath(input: unknown, handle: string): string {
  const home = storefrontPath(handle);
  if (typeof input !== 'string' || input.length > MAX_LENGTH) return home;
  if (input === home) return input;
  if (!input.startsWith(`${home}/`)) return home;
  const rest = input.slice(home.length + 1);
  const segments = rest.split('/');
  const ok = segments.every((s) => /^[A-Za-z0-9._~-]+$/.test(s) && s !== '.' && s !== '..' && !s.includes('..'));
  return ok ? input : home;
}
