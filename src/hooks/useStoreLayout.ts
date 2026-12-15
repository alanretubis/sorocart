import { useState, useEffect, useRef } from 'react';
import { StoreDraft, StoreTheme } from '@/types/store';
import { normalizeComponents, normalizeNavigation, normalizePages } from '@/lib/storeContent';
import { DEFAULT_THEME, storeBrand } from '@/lib/themePresets';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';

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
  const navigation = normalizeNavigation(raw.navigation);
  const theme: StoreTheme = { ...DEFAULT_THEME, ...(raw.theme ?? {}) };
  const brand = storeBrand(theme, navigation);
  if (typeof theme.brandName !== 'string' && brand) theme.brandName = brand;
  return {
    components: normalizeComponents(raw.components),
    // Merge over defaults: the API returns `theme: {}` for stores that have
    // never been saved, and any missing field must keep its default value.
    theme,
    pages: normalizePages(raw.pages),
    navigation,
  };
}

// Throws on a non-2xx response or a network failure, so a failed request can
// never be mistaken for an empty draft.
async function fetchDraft(publicKey: string, storeId: string | null): Promise<StoreDraft> {
  const store = storeId ? `&storeId=${encodeURIComponent(storeId)}` : '';
  const res = await ownerFetch(publicKey, `/api/store/layout?publicKey=${encodeURIComponent(publicKey)}${store}`);
  if (!res.ok) {
    if (isAccountChanged(await res.json().catch(() => null))) throw new Error(ACCOUNT_CHANGED_MESSAGE);
    throw new Error(`Layout request failed with status ${res.status}`);
  }
  const data: DraftResponse = await res.json();
  return normalizeDraft({
    components: data.layout,
    theme: data.theme,
    pages: data.pages,
    navigation: data.navigation,
  });
}

const isAccountChangedError = (e: unknown) => e instanceof Error && e.message === ACCOUNT_CHANGED_MESSAGE;

const GENERIC_SAVE_ERROR = "Your latest changes couldn't be saved.";

interface SaveSession {
  // The account and store this session saves to, as one string (see scopeOf).
  key: string | null;
  // The account the draft belongs to, fixed when the session starts: every save names it (ownerFetch).
  wallet: string | null;
  // The store saves go to; null sends no storeId (the wallet's first store, created by the first save) until
  // a save's response says which store that is.
  storeId: string | null;
  cancelled: boolean;
  blocked: boolean;
  inFlight: boolean;
  pending: string | null;
  latest: string | null;
  // Result of the most recent finished save, which is the one carrying the
  // latest draft once nothing is in flight or pending.
  lastOk: boolean;
  // Edits made while auto-save was off that no save has been queued for yet.
  unsaved: boolean;
  // The draft as the server last confirmed it (loaded, or last saved), for discard.
  saved: StoreDraft | null;
  waiters: Array<() => void>;
}

const newSession = (key: string | null, wallet: string | null, storeId: string | null): SaveSession => ({
  key,
  wallet,
  storeId,
  cancelled: false,
  blocked: false,
  inFlight: false,
  pending: null,
  latest: null,
  lastOk: true,
  unsaved: false,
  saved: null,
  waiters: [],
});
// The draft a save body (see bodyOf) carries.
const draftOfBody = (body: string): StoreDraft => {
  const b = JSON.parse(body) as { layout: StoreDraft['components']; theme: StoreDraft['theme']; pages: StoreDraft['pages']; navigation: StoreDraft['navigation'] };
  return { components: b.layout, theme: b.theme, pages: b.pages, navigation: b.navigation };
};
const isBusy = (s: SaveSession) => s.inFlight || s.pending !== null;
const wakeWaiters = (s: SaveSession) => {
  const waiters = s.waiters;
  s.waiters = [];
  waiters.forEach((w) => w());
};

async function postDraft(accountId: string, body: string): Promise<{ ok: true; storeId: string | null } | { ok: false; error: string; auth?: boolean; accountChanged?: boolean }> {
  try {
    const res = await ownerFetch(accountId, '/api/store/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (res.ok) {
      // A body that is missing or not JSON still counts as saved.
      const data: unknown = await Promise.resolve().then(() => res.json()).catch(() => null);
      const storeId = typeof data === 'object' && data !== null ? (data as { storeId?: unknown }).storeId : null;
      return { ok: true, storeId: typeof storeId === 'string' && storeId ? storeId : null };
    }
    const auth = res.status === 401 || res.status === 403;
    const data: unknown = await res.json().catch(() => null);
    const message =
      typeof data === 'object' && data !== null && 'error' in data ? (data as { error: unknown }).error : null;
    return { ok: false, auth, accountChanged: isAccountChanged(data), error: typeof message === 'string' && message ? message : GENERIC_SAVE_ERROR };
  } catch (e) {
    console.error('Failed to save store', e);
    return { ok: false, error: GENERIC_SAVE_ERROR };
  }
}

interface StoreLayoutOptions {
  // When false, edits stay on screen and are only sent by flushSaves (the Save
  // button, Publish). Defaults to true, the behaviour every other caller has.
  autoSave?: boolean;
  // The store to edit; null or omitted means the wallet's first store (created by the first save).
  storeId?: string | null;
  // Called once a save with no storeId reports the store it went to (for a new wallet, the store that save
  // created), so the page can put it in the URL. The hook keeps its session: no reload, no lost edits.
  onStoreCreated?: (storeId: string) => void;
}

// One string per wallet and store; every piece of state below is keyed by it.
const scopeOf = (publicKey: string | null, storeId: string | null): string | null =>
  publicKey === null ? null : `${publicKey}|${storeId ?? ''}`;

export function useStoreLayout(publicKey: string | null, { autoSave = true, storeId = null, onStoreCreated }: StoreLayoutOptions = {}) {
  // The store a save with no storeId landed in. When the page then selects that same store, the session
  // carries on (same scope) instead of reloading: the store did not change, only its id became known.
  const [learned, setLearned] = useState<{ wallet: string; storeId: string } | null>(null);
  const adopted = learned !== null && learned.wallet === publicKey;
  const scopeStoreId = storeId !== null && learned !== null && adopted && learned.storeId === storeId ? null : storeId;
  const scope = scopeOf(publicKey, scopeStoreId);
  // The store requests go to, read when a session starts: the one asked for, or the learned first store.
  const targetStoreRef = useRef<string | null>(null);
  targetStoreRef.current = scopeStoreId ?? (learned !== null && adopted ? learned.storeId : null);
  const onStoreCreatedRef = useRef(onStoreCreated);
  onStoreCreatedRef.current = onStoreCreated;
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
  const isLoading = scope !== null && loadedKey !== scope && failedKey !== scope;
  const loadError = scope !== null && failedKey === scope;

  // Saves are coalesced: at most one POST is in flight and at most one payload
  // waits behind it. A new edit replaces the waiting payload, so typing never
  // builds a backlog. Every payload is the full draft, so the last one sent
  // is the only result that matters.
  //
  // A cookie belongs to the active server session. Cancel unsent work on
  // wallet changes; old payloads must never drain under a new session cookie.
  const sessionRef = useRef<SaveSession | null>(null);
  // Sessions that still have a save in flight or pending.
  const busySessionsRef = useRef<Set<SaveSession>>(new Set());
  // Bumped whenever the key (or load attempt) changes, so refreshDraft can
  // tell that its answer is for a draft that is no longer on screen.
  const epochRef = useRef(0);
  // Write gate, mirroring loadedKey. A ref so that a callback captured before
  // the key changed still sees the current state when it finally runs.
  const loadedKeyRef = useRef<string | null>(null);
  const [authError, setAuthError] = useState(false);
  // The last read or save of the draft was refused because the session is another account's now.
  const [accountChanged, setAccountChanged] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Mirrors of the current session's unsaved and in-flight state, for the UI.
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    // Nothing from the previous wallet (or the previous attempt) may carry
    // over into the new session.
    epochRef.current += 1;
    loadedKeyRef.current = null;
    const previous = sessionRef.current;
    const session = newSession(scope, publicKey, targetStoreRef.current);
    sessionRef.current = session;
    if (previous) { previous.cancelled = true; previous.pending = null; wakeWaiters(previous); }
    // Previous flushSaves calls return false after the identity change.
    draftRef.current = EMPTY_DRAFT;
    setDraft(EMPTY_DRAFT);
    setSaveError(null);
    setAuthError(false);
    setAccountChanged(false);
    setHasUnsavedChanges(false);
    setIsSaving(false);
    setLoadedKey(null);
    setFailedKey(null);
    if (!scope || !publicKey) return;
    const wallet = publicKey;
    let cancelled = false;
    async function loadLayout(key: string) {
      try {
        // A reconnect must not read a draft older than the saves this hook
        // just made for the same wallet. Stays in the loading state meanwhile.
        for (const busy of Array.from(busySessionsRef.current)) {
          while (busy.key === key && isBusy(busy)) {
            if (cancelled) return;
            await new Promise<void>((resolve) => busy.waiters.push(resolve));
          }
        }
        if (cancelled) return;
        const loadedDraft = await fetchDraft(wallet, session.storeId);
        if (cancelled) return;
        session.saved = loadedDraft;
        draftRef.current = loadedDraft;
        setDraft(loadedDraft);
        loadedKeyRef.current = key;
        setLoadedKey(key);
      } catch (e) {
        if (cancelled) return;
        console.error('Failed to load layout', e);
        setFailedKey(key);
        if (isAccountChangedError(e)) setAccountChanged(true);
        if (e instanceof Error && /status (401|403)/.test(e.message)) {
          setAuthError(true);
          window.dispatchEvent(new Event('sorocart-session-expired'));
        }
      }
    }
    loadLayout(scope);
    return () => {
      cancelled = true;
      session.cancelled = true;
      session.pending = null;
      wakeWaiters(session);
    };
    // publicKey is part of scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, loadAttempt]);

  // Warn before the tab closes while this session has a save in flight,
  // pending or failed. Reads the session at event time, so one listener covers
  // every key; sessions left over from a previous wallet are not counted.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      const session = sessionRef.current;
      if (session && (isBusy(session) || session.unsaved || !session.lastOk)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // Turning auto-save on sends whatever was held back while it was off.
  useEffect(() => {
    if (autoSave && sessionRef.current?.unsaved) void flushSaves();
    // flushSaves is recreated every render; only the switch should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave]);

  const retryLoad = () => {
    if (!loadError) return;
    setFailedKey(null);
    setLoadAttempt((n) => n + 1);
  };

  // Sends the session's pending payload, then whatever replaced it meanwhile,
  // until nothing is left. Only one pump runs per session at a time.
  const pump = async (session: SaveSession) => {
    if (session.inFlight) return;
    session.inFlight = true;
    busySessionsRef.current.add(session);
    if (sessionRef.current === session) setIsSaving(true);
    try {
      while (!session.cancelled && session.pending !== null && session.wallet !== null) {
        const body = session.pending;
        session.pending = null;
        const result = await postDraft(session.wallet, body);
        session.lastOk = result.ok;
        if (result.ok) session.saved = draftOfBody(body);
        if (result.ok && result.storeId && session.storeId === null && !session.cancelled) {
          // The first store is now known: later saves and reads name it.
          session.storeId = result.storeId;
          if (sessionRef.current === session && session.wallet) {
            setLearned({ wallet: session.wallet, storeId: result.storeId });
            onStoreCreatedRef.current?.(result.storeId);
          }
        }
        // Auto-save stops here: the edits stay on screen, unsaved, until the owner saves again (flushSaves).
        if (!result.ok && (result.auth || result.accountChanged)) {
          session.blocked = true;
          session.pending = null;
          session.unsaved = true;
          if (sessionRef.current === session) {
            setHasUnsavedChanges(true);
            if (result.auth) window.dispatchEvent(new Event('sorocart-session-expired'));
          }
        }
        if (sessionRef.current === session) {
          setSaveError(result.ok ? null : result.error);
          setAccountChanged(!result.ok && result.accountChanged === true);
        }
      }
    } finally {
      session.inFlight = false;
      busySessionsRef.current.delete(session);
      if (sessionRef.current === session) setIsSaving(false);
      wakeWaiters(session);
    }
  };

  const queueSave = (session: SaveSession, body: string) => {
    if (session.cancelled) return;
    session.latest = body;
    if (session.blocked) {
      session.unsaved = true;
      if (sessionRef.current === session) setHasUnsavedChanges(true);
      return;
    }
    session.pending = body;
    session.unsaved = false;
    if (sessionRef.current === session) setHasUnsavedChanges(false);
    void pump(session);
  };

  const bodyOf = (session: SaveSession, d: StoreDraft) =>
    JSON.stringify({
      publicKey: session.wallet,
      ...(session.storeId ? { storeId: session.storeId } : {}),
      layout: d.components, theme: d.theme, pages: d.pages, navigation: d.navigation,
    });

  // Applies a patch to the latest draft and saves it. Does nothing at all
  // until this key has loaded successfully: anything on screen before then is
  // not the owner's draft, so it must not overwrite it.
  const updateDraft = (patch: Partial<StoreDraft>) => {
    const session = sessionRef.current;
    if (!scope || !session || session.key !== scope || loadedKeyRef.current !== scope) return;
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const next: StoreDraft = { ...draftRef.current, ...defined };
    draftRef.current = next;
    setDraft(next);
    if (autoSave) {
      queueSave(session, bodyOf(session, next));
    } else {
      session.unsaved = true;
      setHasUnsavedChanges(true);
    }
  };

  const waitForIdle = async (session: SaveSession) => {
    while (sessionRef.current === session && isBusy(session)) {
      await new Promise<void>((resolve) => session.waiters.push(resolve));
    }
  };

  // Waits until nothing is in flight or pending and returns the result of the
  // save carrying the latest draft (an older failure followed by a newer
  // success is a success). If that failed, re-sends the latest payload once so
  // a retry (e.g. clicking Publish again) can recover. Resolves true when
  // nothing has been saved, and false when this key has no successful load
  // (including if the key changes while waiting).
  const flushSaves = async (): Promise<boolean> => {
    const session = sessionRef.current;
    if (!scope || !session || session.key !== scope || loadedKeyRef.current !== scope) return false;
    // Edits held back while auto-save was off are sent now: Save, Publish and
    // switching auto-save on all come through here.
    session.blocked = false;
    if (session.unsaved) queueSave(session, bodyOf(session, draftRef.current));
    await waitForIdle(session);
    if (sessionRef.current !== session) return false;
    if (session.lastOk || session.latest === null) return true;
    queueSave(session, session.latest);
    await waitForIdle(session);
    if (sessionRef.current !== session) return false;
    return session.lastOk;
  };

  // Drops edits that are not saved (held back, or whose save failed) and puts back the draft as the
  // server last confirmed it. A save already in flight still finishes. Does nothing before the load.
  const discard = () => {
    const session = sessionRef.current;
    if (!scope || !session || session.key !== scope || loadedKeyRef.current !== scope || !session.saved) return;
    session.pending = null;
    session.unsaved = false;
    session.latest = null;
    session.lastOk = true;
    draftRef.current = session.saved;
    setDraft(session.saved);
    setHasUnsavedChanges(false);
    setSaveError(null);
    setAccountChanged(false);
  };

  // Replaces the draft: must not be called from an editor with unsaved changes.
  // Refetches the draft and compares it with what is currently rendered,
  // swapping in the new draft if it differs. Both sides go through
  // normalizeDraft, so a legacy or sparse draft doesn't count as changed.
  // A failed refetch leaves the rendered draft alone.
  const refreshDraft = async (): Promise<DraftRefreshResult> => {
    const session = sessionRef.current;
    if (!scope || !publicKey || !session || loadedKeyRef.current !== scope) return 'failed';
    const epoch = epochRef.current;
    try {
      const latest = await fetchDraft(publicKey, session.storeId);
      if (epoch !== epochRef.current || loadedKeyRef.current !== scope) return 'failed';
      setAccountChanged(false);
      const current = normalizeDraft(draftRef.current);
      if (JSON.stringify(latest) === JSON.stringify(current)) return 'unchanged';
      draftRef.current = latest;
      setDraft(latest);
      return 'changed';
    } catch (e) {
      if (epoch !== epochRef.current || loadedKeyRef.current !== scope) return 'failed';
      setAccountChanged(isAccountChangedError(e));
      if (e instanceof Error && /status (401|403)/.test(e.message)) { setAuthError(true); window.dispatchEvent(new Event('sorocart-session-expired')); }
      return 'failed';
    }
  };

  return {
    components: draft.components,
    theme: draft.theme,
    pages: draft.pages,
    navigation: draft.navigation,
    updateDraft,
    saveError,
    hasUnsavedChanges,
    isSaving,
    flushSaves,
    discard,
    refreshDraft,
    isLoading,
    loadError,
    authError,
    accountChanged,
    retryLoad,
    // The store a save with no storeId went to (for a new owner, the one it created); null until then.
    createdStoreId: learned !== null && adopted ? learned.storeId : null,
  };
}
