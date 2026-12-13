// Storefront addresses. Kept free of server imports so client components can build links too;
// src/lib/stores/queries.ts re-exports it for server code.

// A store's public address: `/s/{handle}`, plus an optional sub-path (`cart`, `order/3`, `products?q=a`).
export function storefrontPath(handle: string, rest?: string): string {
  const base = `/s/${encodeURIComponent(handle)}`;
  const tail = rest?.replace(/^\/+/, '') ?? '';
  return tail ? `${base}/${tail}` : base;
}

// A store as the storefront needs it: its handle for addresses and public API calls, its owner's wallet
// for what stays keyed by wallet (saved notice dismissals).
export type StorefrontStore = { handle: string; ownerWallet: string };
