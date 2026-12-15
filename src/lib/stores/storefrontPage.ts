import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { firstStoreOfWallet, storeByHandle, storefrontPath, type StoreRef, type StorefrontStore } from '@/lib/stores/queries';

export type PageSearch = Record<string, string | string[] | undefined>;

// A wallet in the handle place (R3), in any case as typed, means that wallet's first store.
const WALLET_PATTERN = /^G[A-Z2-7]{55}$/i;

// One lookup per request, shared by a storefront layout and its page.
const lookup = cache(storeByHandle);

function queryOf(search: PageSearch | undefined): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search ?? {})) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, v);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

// The store a `/s/{handle}/{rest}` page shows. An unknown handle is the 404 page; an old handle, or the
// handle spelled in another case, is a 308 to the current address with the same sub-path and query.
// A wallet is a 308 to its first store's address (404 when it has none). `rest` is already URL-encoded.
export async function storefrontStore(handle: string, rest: string, search?: PageSearch): Promise<{ id: string; ownerId: string; store: StorefrontStore }> {
  if (WALLET_PATTERN.test(handle)) {
    const first = await firstStoreOfWallet(handle.toUpperCase());
    if (!first) notFound();
    permanentRedirect(`${storefrontPath(first.handle, rest)}${queryOf(search)}`);
  }
  const found = await lookup(handle);
  if (!found) notFound();
  const current = 'redirectTo' in found ? found.redirectTo : found.store.handle;
  if (current !== handle || !('store' in found)) permanentRedirect(`${storefrontPath(current, rest)}${queryOf(search)}`);
  return { id: found.store.id, ownerId: found.store.ownerId, store: storefrontOf(found.store) };
}

// Publishing needs a wallet, so a published storefront always has one. Only a draft preview of a store
// whose account has no wallet yet gets '' (its notice dismissals are then kept under '').
function storefrontOf(store: StoreRef): StorefrontStore {
  return { handle: store.handle, ownerWallet: store.ownerWallet ?? '' };
}

// The preview layout's read: the store and its owning account when the handle is current, null for an old or
// unknown one (its page redirects or shows the 404 page).
export async function currentStore(handle: string): Promise<(StorefrontStore & { ownerId: string }) | null> {
  if (WALLET_PATTERN.test(handle)) return null;
  const found = await lookup(handle);
  if (!found || !('store' in found) || found.store.handle !== handle) return null;
  return { ...storefrontOf(found.store), ownerId: found.store.ownerId };
}
