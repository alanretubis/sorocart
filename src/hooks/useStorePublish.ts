import { useState, useEffect, useRef } from 'react';
import { ownerFetch } from '@/lib/ownerFetch';

// The error when the publish's own save failed. The reason is the save's, shown where saving is.
export const NOT_PUBLISHED = "Your latest changes couldn't be saved, so nothing was published.";

export interface UseStorePublishResult {
  publishedAt: string | null;
  isLoading: boolean;
  // The status check failed, so a null publishedAt says nothing about whether
  // the store has been published.
  statusError: boolean;
  isPublishing: boolean;
  // Resolves true only when the snapshot was actually published.
  publish: () => Promise<boolean>;
  error: string | null;
  // The last publish was refused because the account has no wallet yet (409 wallet_required): the caller
  // shows the wallet step, then publishes again.
  walletRequired: boolean;
}

// Call this ONCE per page and pass the result down as props, the same way
// useProducts is used; separate calls hold separate state.
// `ownerKey` is the account the page works as, which every request names; `storeId` the store to read and publish
// (null: not known yet, so there is no status to read). `createdStoreId` is the store this page's own first save
// created (useStoreLayout): when the page then selects it, state and a publish under way carry on, since only its
// id became known.
export function useStorePublish(
  ownerKey: string | null,
  flushDraft?: () => Promise<boolean>,
  storeId: string | null = null,
  createdStoreId: string | null = null,
): UseStorePublishResult {
  const scopeStoreId = storeId !== null && storeId === createdStoreId ? null : storeId;
  const scope = ownerKey === null ? null : `${ownerKey}|${scopeStoreId ?? ''}`;
  // The store requests name, as of the last render, read when they are sent. A publish whose own flush just
  // created the store can still find null here; it then sends no storeId, and the server publishes the account's
  // first store (the one just created), or refuses an account that has none.
  const target = useRef<string | null>(null);
  target.current = storeId ?? createdStoreId;
  const currentKey = useRef(scope);
  currentKey.current = scope;
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [statusError, setStatusError] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [walletRequired, setWalletRequired] = useState(false);

  useEffect(() => {
    // Clear the previous owner's or store's publish state whenever the key changes.
    setPublishedAt(null);
    setIsPublishing(false);
    setStatusError(false);
    setError(null);
    setWalletRequired(false);
    const store = target.current;
    // Without a store there is nothing to ask about: an owner's key is never a public store key.
    if (!ownerKey || !store) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    async function loadPublished(account: string, id: string) {
      try {
        const res = await ownerFetch(account, `/api/store/published?storeId=${encodeURIComponent(id)}`);
        if (!res.ok) throw new Error(`Publish status request failed with status ${res.status}`);
        const data = await res.json();
        if (!cancelled) setPublishedAt(data.publishedAt ?? null);
      } catch (e) {
        if (!cancelled) {
          console.error('Failed to load published store', e);
          setStatusError(true);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadPublished(ownerKey, store);
    return () => {
      cancelled = true;
    };
    // scope is ownerKey and the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const publish = async (): Promise<boolean> => {
    if (!scope || ownerKey === null || currentKey.current !== scope) return false;
    const owner = scope;
    setIsPublishing(true);
    setError(null);
    setWalletRequired(false);
    try {
      if (flushDraft && !(await flushDraft())) {
        if (currentKey.current !== owner) return false;
        setError(NOT_PUBLISHED);
        return false;
      }
      if (currentKey.current !== owner) return false;
      const res = await ownerFetch(ownerKey, '/api/store/published', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicKey: ownerKey, ...(target.current ? { storeId: target.current } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (currentKey.current !== owner) return false;
      if (!res.ok) {
        if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
        if (res.status === 409 && data.code === 'wallet_required') setWalletRequired(true);
        else setError(data.error || 'Failed to publish store');
        return false;
      }
      setPublishedAt(data.publishedAt ?? null);
      setStatusError(false);
      return true;
    } catch (e) {
      if (currentKey.current !== owner) return false;
      setError(e instanceof Error ? e.message : 'Failed to publish store');
      return false;
    } finally {
      if (currentKey.current === owner) setIsPublishing(false);
    }
  };

  return { publishedAt, isLoading, statusError, isPublishing, publish, error, walletRequired };
}
