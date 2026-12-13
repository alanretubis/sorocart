export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'www', 'api', 'admin', 'app', 'mail', 'static', 'store', 's', 'new',
  'account', 'billing', 'help', 'support', 'sorocart',
]);

const MAX_LENGTH = 63;
// The handle format (3–63 lowercase letters, digits or hyphens, no hyphen at either end). This module has no
// server imports, so the service worker (src/pwa/storefront.ts) uses the same pattern.
export const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
const FORMAT_ERROR = 'Use 3 to 63 lowercase letters, numbers or hyphens, not starting or ending with a hyphen.';
const RESERVED_ERROR = 'That handle is reserved.';
// A Stellar wallet in lower case. /s/{value} and store= read such a value as a wallet (R3), so no handle may have this shape.
const WALLET_SHAPE = /^g[a-z2-7]{55}$/;
const isReserved = (handle: string) => RESERVED_HANDLES.has(handle) || WALLET_SHAPE.test(handle);

export type HandleResult = { ok: true; handle: string } | { ok: false; error: string };

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateHandle(raw: unknown): HandleResult {
  if (typeof raw !== 'string') return { ok: false, error: FORMAT_ERROR };
  const handle = normalizeHandle(raw);
  if (!HANDLE_PATTERN.test(handle)) return { ok: false, error: FORMAT_ERROR };
  if (isReserved(handle)) return { ok: false, error: RESERVED_ERROR };
  return { ok: true, handle };
}

// Suggests a handle from a store name. Always returns a handle that passes validateHandle.
export function slugifyHandle(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_LENGTH)
    .replace(/-+$/, '');
  if (slug === '') return 'my-store';
  // Only short, reserved or wallet-shaped bases need the suffix; all are far below MAX_LENGTH.
  return slug.length < 3 || isReserved(slug) ? `${slug}-store` : slug;
}
