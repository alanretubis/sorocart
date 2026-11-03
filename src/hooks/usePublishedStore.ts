import { useState, useEffect } from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';
import { DEFAULT_THEME } from '@/hooks/useStoreLayout';

export function usePublishedStore(publicKey: string | null) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [theme, setTheme] = useState<StoreTheme>(DEFAULT_THEME);
  // The publicKey whose published snapshot has finished loading (successfully
  // or not). isLoading is derived from it rather than stored separately so it
  // is true on the very first render for a new publicKey.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const isLoading = publicKey !== null && loadedKey !== publicKey;

  useEffect(() => {
    if (!publicKey) {
      // Forget the previous load so reconnecting (even with the same key)
      // goes back through the loading state instead of showing stale data.
      setLoadedKey(null);
      return;
    }
    let cancelled = false;
    async function loadPublished() {
      try {
        const res = await fetch(`/api/store/published?publicKey=${publicKey}`);
        const data = await res.json();
        if (cancelled) return;
        setComponents(data.layout ?? []);
        // Merge over defaults: the API returns `theme: {}` for stores that
        // have never been published, and any missing field must keep its
        // default value.
        setTheme({ ...DEFAULT_THEME, ...(data.theme ?? {}) });
      } catch (e) {
        if (!cancelled) console.error('Failed to load published store', e);
      } finally {
        if (!cancelled) setLoadedKey(publicKey);
      }
    }
    loadPublished();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  return { components, theme, isLoading };
}
