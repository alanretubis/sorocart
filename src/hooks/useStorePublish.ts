import { useState, useEffect, useRef } from 'react';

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
}

// Call this ONCE per page and pass the result down as props, the same way
// useProducts is used; separate calls hold separate state.
export function useStorePublish(
  publicKey: string | null,
  flushDraft?: () => Promise<boolean>,
): UseStorePublishResult {
  const currentKey = useRef(publicKey);
  currentKey.current = publicKey;
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [statusError, setStatusError] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Clear the previous wallet's publish state whenever the key changes.
    setPublishedAt(null);
    setIsPublishing(false);
    setStatusError(false);
    setError(null);
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    const key = publicKey;
    async function loadPublished() {
      try {
        const res = await fetch(`/api/store/published?publicKey=${encodeURIComponent(key)}`);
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
    loadPublished();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const publish = async (): Promise<boolean> => {
    if (!publicKey || currentKey.current !== publicKey) return false;
    const owner = publicKey;
    setIsPublishing(true);
    setError(null);
    try {
      if (flushDraft && !(await flushDraft())) {
        if (currentKey.current !== owner) return false;
        setError("Your latest changes couldn't be saved, so nothing was published. Please try again.");
        return false;
      }
      if (currentKey.current !== owner) return false;
      const res = await fetch('/api/store/published', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (currentKey.current !== owner) return false;
      if (!res.ok) {
        if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
        setError(data.error || 'Failed to publish store');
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

  return { publishedAt, isLoading, statusError, isPublishing, publish, error };
}
