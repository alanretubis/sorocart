'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export interface StoreSummary {
  id: string;
  handle: string;
  name: string;
}

export interface SelectedStore {
  // The store the owner pages act on: the URL's `?store=`, else the owner's first store, else null (a wallet
  // with no store yet, or while the list loads). Owner API calls omit storeId when this is null.
  storeId: string | null;
  // The `?store=` the URL asked for (null without one). Links between owner pages carry this.
  requestedId: string | null;
  stores: StoreSummary[];
  limit: number;
  // What to say at the limit, such as a plan's upgrade prompt; undefined until the list loads.
  limitMessage?: string;
  // The list has loaded, or failed to: the pages then use the URL's store, or report loadFailed without one.
  ready: boolean;
  // The URL asked for a store this wallet does not have.
  notFound: boolean;
  // The list failed to load and the URL names no store, so whether the owner has a store is unknown. The pages
  // say so (with refresh as the retry) instead of showing an owner without stores.
  loadFailed: boolean;
  // Why the last list request failed, when the owner can act on it (the session is another account's now).
  loadMessage: string | null;
  select(id: string): void;
  refresh(): Promise<void>;
}

// The owner's stores and the one chosen in the URL. Call this once per page, with the wallet whose stores
// to load (null while signed out or hydrating).
export function useSelectedStore(publicKey: string | null): SelectedStore {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params?.get('store') || null;
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [limit, setLimit] = useState(1);
  const [limitMessage, setLimitMessage] = useState<string>();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // The wallet whose list last loaded successfully: only that list can say a store is missing.
  const [listedFor, setListedFor] = useState<string | null>(null);
  const [loadMessage, setLoadMessage] = useState<string | null>(null);
  // Stores this page itself selected (one it just created, or the one a first save created): they are
  // trusted before the list has caught up, so they never read as "not found".
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set());
  const activeKey = useRef(publicKey);
  activeKey.current = publicKey;
  const seq = useRef(0);

  const load = useCallback(async (key: string) => {
    const n = ++seq.current;
    try {
      const res = await ownerFetch(key, '/api/stores', { cache: 'no-store' });
      if (activeKey.current !== key || n !== seq.current) return;
      if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data: unknown = await res.json().catch(() => null);
      if (activeKey.current !== key || n !== seq.current) return;
      setLoadMessage(isAccountChanged(data) ? ACCOUNT_CHANGED_MESSAGE : null);
      if (res.ok && isStoreList(data)) {
        setStores(data.stores);
        setLimit(data.limit);
        setLimitMessage(data.limitMessage);
        setListedFor(key);
      }
    } catch {
      if (activeKey.current === key && n === seq.current) setLoadMessage(null);
      // A failed list keeps the URL's store usable; without one it is reported as loadFailed.
    } finally {
      if (activeKey.current === key && n === seq.current) setLoadedFor(key);
    }
  }, []);

  useEffect(() => {
    // The previous wallet's stores go at once.
    setStores([]);
    setLimit(1);
    setLimitMessage(undefined);
    setLoadedFor(null);
    setListedFor(null);
    setLoadMessage(null);
    setKnown(new Set());
    if (publicKey) void load(publicKey);
  }, [publicKey, load]);

  const refresh = useCallback(async () => {
    if (publicKey) await load(publicKey);
  }, [publicKey, load]);

  const select = useCallback((id: string) => {
    setKnown((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set('store', id);
    router.replace(`${pathname ?? '/'}?${next.toString()}`, { scroll: false });
  }, [params, pathname, router]);

  const ready = publicKey !== null && loadedFor === publicKey;
  const listed = requested !== null && (stores.some((s) => s.id === requested) || known.has(requested));
  // Only a list that actually loaded can say a store is missing; after a failed load the server decides.
  const notFound = ready && listedFor === publicKey && requested !== null && !listed;
  const loadFailed = ready && listedFor !== publicKey && requested === null;
  const storeId = notFound ? null : requested ?? stores[0]?.id ?? null;

  return { storeId, requestedId: requested, stores, limit, limitMessage, ready, notFound, loadFailed, loadMessage, select, refresh };
}

export function isStoreList(data: unknown): data is { stores: StoreSummary[]; limit: number; limitMessage?: string } {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return Array.isArray(d.stores) && typeof d.limit === 'number' && (d.limitMessage === undefined || typeof d.limitMessage === 'string') && d.stores.every((s) =>
    typeof s === 'object' && s !== null && typeof (s as StoreSummary).id === 'string' &&
    typeof (s as StoreSummary).handle === 'string' && typeof (s as StoreSummary).name === 'string');
}

// A link to an owner page that keeps the selected store: `/orders` → `/orders?store=…`.
export function ownerHref(path: string, storeId: string | null): string {
  if (!storeId) return path;
  const [base, hash = ''] = path.split('#');
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}store=${encodeURIComponent(storeId)}${hash ? `#${hash}` : ''}`;
}
