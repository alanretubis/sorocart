import { useState, useEffect } from 'react';
import { StoreComponent, StoreNavigation, StorePage, StoreTheme } from '@/types/store';
import { normalizeComponents, normalizeNavigation, normalizePages } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { OFFLINE_STOREFRONT_HEADER, storefrontDataPath } from '@/pwa/storefront';

// `storeKey` is the store's handle (a public store value; a wallet would mean its first store).
export function usePublishedStore(storeKey: string | null, offlineEnabled = false) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [theme, setTheme] = useState<StoreTheme>(DEFAULT_THEME);
  const [pages, setPages] = useState<StorePage[]>([]);
  const [navigation, setNavigation] = useState<StoreNavigation | null>(null);
  // The storeKey whose published snapshot loaded successfully, and the one
  // whose load failed. isLoading and error are derived from them rather than
  // stored separately so both are right on the very first render for a new
  // storeKey.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [offlineKey, setOfflineKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // The storeKey the server marked unavailable (`available: false`); a copy without the field is available.
  const [unavailableKey, setUnavailableKey] = useState<string | null>(null);
  const isLoading = storeKey !== null && loadedKey !== storeKey && failedKey !== storeKey;
  const error = storeKey !== null && failedKey === storeKey;

  useEffect(() => {
    // Forget the previous load so reconnecting (even with the same key) goes
    // back through the loading state instead of showing stale data.
    setComponents([]);
    setTheme(DEFAULT_THEME);
    setPages([]);
    setNavigation(null);
    setLoadedKey(null);
    setFailedKey(null);
    setOfflineKey(null);
    setUnavailableKey(null);
    if (!storeKey) return;
    let cancelled = false;
    async function loadPublished(key: string) {
      try {
        const res = await fetch(storefrontDataPath('published', key, offlineEnabled));
        if (!res.ok) throw new Error(`Published store request failed with status ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setComponents(normalizeComponents(data.layout));
        // Merge over defaults: the API returns `theme: {}` for stores that
        // have never been published, and any missing field must keep its
        // default value.
        setTheme({ ...DEFAULT_THEME, ...(data.theme ?? {}) });
        setPages(normalizePages(data.pages));
        setNavigation(normalizeNavigation(data.navigation));
        setOfflineKey(res.headers?.get(OFFLINE_STOREFRONT_HEADER) === '1' ? key : null);
        setUnavailableKey(data.available === false ? key : null);
        setLoadedKey(key);
      } catch (e) {
        if (cancelled) return;
        console.error('Failed to load published store', e);
        setFailedKey(key);
      }
    }
    loadPublished(storeKey);
    return () => {
      cancelled = true;
    };
  }, [storeKey, offlineEnabled]);

  return {
    components, theme, pages, navigation, isLoading, error,
    isOffline: storeKey !== null && storeKey === offlineKey,
    available: storeKey === null || storeKey !== unavailableKey,
  };
}
