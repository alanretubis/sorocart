import { useState, useEffect } from 'react';

export interface UseStorePublishResult {
  publishedAt: string | null;
  isLoading: boolean;
  isPublishing: boolean;
  publish: () => Promise<void>;
  error: string | null;
}

// Call this ONCE per page and pass the result down as props, the same way
// useProducts is used; separate calls hold separate state.
export function useStorePublish(
  publicKey: string | null,
  flushDraft?: () => Promise<boolean>,
): UseStorePublishResult {
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Clear the previous wallet's publish state whenever the key changes.
    setPublishedAt(null);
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
        const data = await res.json();
        if (!cancelled && res.ok) {
          setPublishedAt(data.publishedAt ?? null);
        }
      } catch (e) {
        console.error('Failed to load published store', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadPublished();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const publish = async () => {
    if (!publicKey) return;
    setIsPublishing(true);
    setError(null);
    try {
      if (flushDraft && !(await flushDraft())) {
        setError("Your latest changes couldn't be saved, so nothing was published. Please try again.");
        return;
      }
      const res = await fetch('/api/store/published', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Failed to publish store');
        return;
      }
      setPublishedAt(data.publishedAt ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to publish store');
    } finally {
      setIsPublishing(false);
    }
  };

  return { publishedAt, isLoading, isPublishing, publish, error };
}
