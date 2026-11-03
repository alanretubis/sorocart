import { useState, useEffect } from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';

export const DEFAULT_THEME: StoreTheme = {
  primaryColor: '#3b82f6',
  backgroundColor: '#ffffff',
  textColor: '#1e293b',
  fontFamily: 'Inter',
};

export function useStoreLayout(publicKey: string | null) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [theme, setTheme] = useState<StoreTheme>(DEFAULT_THEME);
  // The publicKey whose layout has finished loading (successfully or not).
  // isLoading is derived from it rather than stored separately so it is true
  // on the very first render for a new publicKey. The builder page calls this
  // hook with `null` until the wallet store rehydrates; a stored boolean would
  // already be false by the time the real key arrives, letting the canvas and
  // theme editor accept edits (and save) before the saved layout had loaded.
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
    async function loadLayout() {
      try {
        const res = await fetch(`/api/store/layout?publicKey=${publicKey}`);
        const data = await res.json();
        if (cancelled) return;
        if (data.layout) {
          setComponents(data.layout);
        } else {
          setComponents([
            { id: '1', type: 'HERO', props: { title: 'Welcome to my Store' }, position: 0 },
            { id: '2', type: 'PRODUCT_GRID', props: {}, position: 1 },
          ]);
        }
        // Merge over defaults: the API returns `theme: {}` for stores that have
        // never been saved, and any missing field must keep its default value.
        setTheme({ ...DEFAULT_THEME, ...(data.theme ?? {}) });
      } catch (e) {
        if (!cancelled) console.error('Failed to load layout', e);
      } finally {
        if (!cancelled) setLoadedKey(publicKey);
      }
    }
    loadLayout();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const saveStore = async (newComponents: StoreComponent[], newTheme: StoreTheme) => {
    if (!publicKey) return;
    try {
      await fetch('/api/store/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKey,
          layout: newComponents,
          theme: newTheme,
        }),
      });
    } catch (e) {
      console.error('Failed to save store', e);
    }
  };

  return { components, setComponents, theme, setTheme, saveStore, isLoading };
}
