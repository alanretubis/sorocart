import { useState, useEffect, useRef } from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';

export const DEFAULT_THEME: StoreTheme = {
  primaryColor: '#3b82f6',
  backgroundColor: '#ffffff',
  textColor: '#1e293b',
  fontFamily: 'Inter',
};

export type DraftRefreshResult = 'unchanged' | 'changed' | 'failed';

interface DraftResponse {
  layout?: StoreComponent[] | null;
  theme?: Partial<StoreTheme> | null;
}

// Throws on a non-2xx response or a network failure, so a failed request can
// never be mistaken for an empty draft.
async function fetchDraft(publicKey: string): Promise<{ components: StoreComponent[]; theme: StoreTheme }> {
  const res = await fetch(`/api/store/layout?publicKey=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Layout request failed with status ${res.status}`);
  const data: DraftResponse = await res.json();
  return {
    components: data.layout ?? [],
    // Merge over defaults: the API returns `theme: {}` for stores that have
    // never been saved, and any missing field must keep its default value.
    theme: { ...DEFAULT_THEME, ...(data.theme ?? {}) },
  };
}

export function useStoreLayout(publicKey: string | null) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [theme, setTheme] = useState<StoreTheme>(DEFAULT_THEME);
  // The publicKey whose layout loaded successfully, and the one whose load
  // failed. isLoading and loadError are derived from them rather than stored
  // separately so both are right on the very first render for a new publicKey.
  // The builder page calls this hook with `null` until the wallet store
  // rehydrates; a stored boolean would already be false by the time the real
  // key arrives, letting the canvas and theme editor accept edits (and save)
  // before the saved layout had loaded.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const isLoading = publicKey !== null && loadedKey !== publicKey && failedKey !== publicKey;
  const loadError = publicKey !== null && failedKey === publicKey;

  // Saves are serialized through a promise queue so they reach the server in
  // order. Each queued save resolves to true only when the server accepted it.
  // Every save is a full snapshot, so only the latest result matters.
  const queueRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const latestPayloadRef = useRef<string | null>(null);
  // Write gate, mirroring loadedKey. A ref so that a callback captured before
  // the key changed still sees the current state when it finally runs.
  const loadedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    // Nothing from the previous wallet (or the previous attempt) may carry
    // over. An in-flight save keeps its own key in its body and just finishes.
    loadedKeyRef.current = null;
    queueRef.current = Promise.resolve(true);
    latestPayloadRef.current = null;
    setComponents([]);
    setTheme(DEFAULT_THEME);
    setLoadedKey(null);
    setFailedKey(null);
    if (!publicKey) return;
    let cancelled = false;
    async function loadLayout(key: string) {
      try {
        const draft = await fetchDraft(key);
        if (cancelled) return;
        setComponents(draft.components);
        setTheme(draft.theme);
        loadedKeyRef.current = key;
        setLoadedKey(key);
      } catch (e) {
        if (cancelled) return;
        console.error('Failed to load layout', e);
        setFailedKey(key);
      }
    }
    loadLayout(publicKey);
    return () => {
      cancelled = true;
    };
  }, [publicKey, loadAttempt]);

  const retryLoad = () => {
    if (!loadError) return;
    setFailedKey(null);
    setLoadAttempt((n) => n + 1);
  };

  const enqueueSave = (body: string): Promise<boolean> => {
    const next = queueRef.current.then(async () => {
      try {
        const res = await fetch('/api/store/layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
        if (!res.ok) {
          console.error('Failed to save store', res.status);
          return false;
        }
        return true;
      } catch (e) {
        console.error('Failed to save store', e);
        return false;
      }
    });
    queueRef.current = next;
    return next;
  };

  // No-op until this key has loaded successfully: anything on screen before
  // then is not the owner's draft, so it must not overwrite it.
  const saveStore = async (newComponents: StoreComponent[], newTheme: StoreTheme) => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return;
    const body = JSON.stringify({
      publicKey,
      layout: newComponents,
      theme: newTheme,
    });
    latestPayloadRef.current = body;
    await enqueueSave(body);
  };

  // Waits for pending saves and returns the latest save's result. If that
  // failed, re-queues the latest payload once so a retry (e.g. clicking
  // Publish again) can recover. Resolves true when nothing has been saved, and
  // false when this key has no successful load (including if the key changes
  // while waiting).
  const flushSaves = async (): Promise<boolean> => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return false;
    const ok = await queueRef.current;
    if (loadedKeyRef.current !== publicKey) return false;
    if (ok || latestPayloadRef.current === null) return true;
    return enqueueSave(latestPayloadRef.current);
  };

  // Refetches the draft and compares it with what is currently rendered,
  // swapping in the new draft if it differs. Both sides have been through
  // fetchDraft's theme merge, so a sparse saved theme doesn't count as changed.
  // A failed refetch leaves the rendered draft alone.
  const refreshDraft = async (): Promise<DraftRefreshResult> => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return 'failed';
    try {
      const latest = await fetchDraft(publicKey);
      if (loadedKeyRef.current !== publicKey) return 'failed';
      const unchanged =
        JSON.stringify(latest.components) === JSON.stringify(components) &&
        JSON.stringify(latest.theme) === JSON.stringify(theme);
      if (unchanged) return 'unchanged';
      setComponents(latest.components);
      setTheme(latest.theme);
      return 'changed';
    } catch (e) {
      console.error('Failed to refresh draft', e);
      return 'failed';
    }
  };

  return {
    components,
    setComponents,
    theme,
    setTheme,
    saveStore,
    flushSaves,
    refreshDraft,
    isLoading,
    loadError,
    retryLoad,
  };
}
