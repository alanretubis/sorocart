import { useState, useEffect, useRef } from 'react';
import { StoreDraft, StoreTheme } from '@/types/store';
import { normalizeComponents, normalizeNavigation, normalizePages } from '@/lib/storeContent';

export const DEFAULT_THEME: StoreTheme = {
  primaryColor: '#3b82f6',
  backgroundColor: '#ffffff',
  textColor: '#1e293b',
  fontFamily: 'Inter',
};

const EMPTY_DRAFT: StoreDraft = { components: [], theme: DEFAULT_THEME, pages: [], navigation: null };

export type DraftRefreshResult = 'unchanged' | 'changed' | 'failed';

interface DraftResponse {
  layout?: unknown;
  theme?: Partial<StoreTheme> | null;
  pages?: unknown;
  navigation?: unknown;
}

// One normalization for every draft, whether it came from the server or from
// what is on screen, so comparing the two never reads a legacy or sparse draft
// as changed just because of its shape.
function normalizeDraft(raw: {
  components?: unknown;
  theme?: Partial<StoreTheme> | null;
  pages?: unknown;
  navigation?: unknown;
}): StoreDraft {
  return {
    components: normalizeComponents(raw.components),
    // Merge over defaults: the API returns `theme: {}` for stores that have
    // never been saved, and any missing field must keep its default value.
    theme: { ...DEFAULT_THEME, ...(raw.theme ?? {}) },
    pages: normalizePages(raw.pages),
    navigation: normalizeNavigation(raw.navigation),
  };
}

// Throws on a non-2xx response or a network failure, so a failed request can
// never be mistaken for an empty draft.
async function fetchDraft(publicKey: string): Promise<StoreDraft> {
  const res = await fetch(`/api/store/layout?publicKey=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Layout request failed with status ${res.status}`);
  const data: DraftResponse = await res.json();
  return normalizeDraft({
    components: data.layout,
    theme: data.theme,
    pages: data.pages,
    navigation: data.navigation,
  });
}

export function useStoreLayout(publicKey: string | null) {
  const [draft, setDraft] = useState<StoreDraft>(EMPTY_DRAFT);
  // The latest draft, so a patch is always applied to the newest values and
  // never to a stale render's copy.
  const draftRef = useRef<StoreDraft>(EMPTY_DRAFT);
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

  // Saves are coalesced: at most one POST is in flight and at most one payload
  // waits behind it. A new edit replaces the waiting payload, so typing never
  // builds a backlog. Every payload is the full draft, so the last one sent
  // is the only result that matters.
  const inFlightRef = useRef(false);
  const pendingRef = useRef<string | null>(null);
  const latestPayloadRef = useRef<string | null>(null);
  // Result of the most recent finished save, which is the one carrying the
  // latest draft once nothing is in flight or pending.
  const lastResultRef = useRef(true);
  const idleWaitersRef = useRef<Array<() => void>>([]);
  // Bumped whenever the key (or load attempt) changes. A save that started in
  // an earlier epoch keeps its own key in its body and just finishes; it must
  // not touch the refs of the current one.
  const epochRef = useRef(0);
  // Write gate, mirroring loadedKey. A ref so that a callback captured before
  // the key changed still sees the current state when it finally runs.
  const loadedKeyRef = useRef<string | null>(null);

  const wakeWaiters = () => {
    const waiters = idleWaitersRef.current;
    idleWaitersRef.current = [];
    waiters.forEach((w) => w());
  };

  useEffect(() => {
    // Nothing from the previous wallet (or the previous attempt) may carry
    // over.
    epochRef.current += 1;
    loadedKeyRef.current = null;
    inFlightRef.current = false;
    pendingRef.current = null;
    latestPayloadRef.current = null;
    lastResultRef.current = true;
    wakeWaiters(); // let flushSaves calls waiting on the old epoch return false
    draftRef.current = EMPTY_DRAFT;
    setDraft(EMPTY_DRAFT);
    setLoadedKey(null);
    setFailedKey(null);
    if (!publicKey) return;
    let cancelled = false;
    async function loadLayout(key: string) {
      try {
        const loadedDraft = await fetchDraft(key);
        if (cancelled) return;
        draftRef.current = loadedDraft;
        setDraft(loadedDraft);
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

  const post = async (body: string): Promise<boolean> => {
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
  };

  // Sends the pending payload, then whatever replaced it meanwhile, until
  // nothing is left. Only one pump runs at a time.
  const pump = async () => {
    if (inFlightRef.current) return;
    const epoch = epochRef.current;
    inFlightRef.current = true;
    while (pendingRef.current !== null) {
      const body = pendingRef.current;
      pendingRef.current = null;
      const ok = await post(body);
      // The key changed while this was in flight: the refs now belong to the
      // new epoch, so leave them alone.
      if (epoch !== epochRef.current) return;
      lastResultRef.current = ok;
    }
    inFlightRef.current = false;
    wakeWaiters();
  };

  const queueSave = (body: string) => {
    latestPayloadRef.current = body;
    pendingRef.current = body;
    void pump();
  };

  // Applies a patch to the latest draft and saves it. Does nothing at all
  // until this key has loaded successfully: anything on screen before then is
  // not the owner's draft, so it must not overwrite it.
  const updateDraft = (patch: Partial<StoreDraft>) => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return;
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const next: StoreDraft = { ...draftRef.current, ...defined };
    draftRef.current = next;
    setDraft(next);
    queueSave(
      JSON.stringify({
        publicKey,
        layout: next.components,
        theme: next.theme,
        pages: next.pages,
        navigation: next.navigation,
      }),
    );
  };

  const waitForIdle = async (epoch: number) => {
    while (epoch === epochRef.current && (inFlightRef.current || pendingRef.current !== null)) {
      await new Promise<void>((resolve) => idleWaitersRef.current.push(resolve));
    }
  };

  // Waits until nothing is in flight or pending and returns the result of the
  // save carrying the latest draft (an older failure followed by a newer
  // success is a success). If that failed, re-sends the latest payload once so
  // a retry (e.g. clicking Publish again) can recover. Resolves true when
  // nothing has been saved, and false when this key has no successful load
  // (including if the key changes while waiting).
  const flushSaves = async (): Promise<boolean> => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return false;
    const epoch = epochRef.current;
    await waitForIdle(epoch);
    if (epoch !== epochRef.current) return false;
    if (lastResultRef.current || latestPayloadRef.current === null) return true;
    queueSave(latestPayloadRef.current);
    await waitForIdle(epoch);
    if (epoch !== epochRef.current) return false;
    return lastResultRef.current;
  };

  // Refetches the draft and compares it with what is currently rendered,
  // swapping in the new draft if it differs. Both sides go through
  // normalizeDraft, so a legacy or sparse draft doesn't count as changed.
  // A failed refetch leaves the rendered draft alone.
  const refreshDraft = async (): Promise<DraftRefreshResult> => {
    if (!publicKey || loadedKeyRef.current !== publicKey) return 'failed';
    const epoch = epochRef.current;
    try {
      const latest = await fetchDraft(publicKey);
      if (epoch !== epochRef.current || loadedKeyRef.current !== publicKey) return 'failed';
      const current = normalizeDraft(draftRef.current);
      if (JSON.stringify(latest) === JSON.stringify(current)) return 'unchanged';
      draftRef.current = latest;
      setDraft(latest);
      return 'changed';
    } catch (e) {
      console.error('Failed to refresh draft', e);
      return 'failed';
    }
  };

  return {
    components: draft.components,
    theme: draft.theme,
    pages: draft.pages,
    navigation: draft.navigation,
    updateDraft,
    flushSaves,
    refreshDraft,
    isLoading,
    loadError,
    retryLoad,
  };
}
