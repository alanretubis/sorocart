import { useState, useEffect } from 'react';

export interface UseStorePublishResult {
  publishedAt: string | null;
  isPublishing: boolean;
  publish: () => Promise<void>;
  error: string | null;
}

// Call this ONCE per page and pass the result down as props, the same way
// useProducts is used; separate calls hold separate state.
export function useStorePublish(publicKey: string | null): UseStorePublishResult {
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Clear the previous wallet's publish state whenever the key changes.
    setPublishedAt(null);
    setError(null);
    if (!publicKey) return;
    let cancelled = false;
    async function loadPublished() {
      try {
        const res = await fetch(
          `/api/store/published?publicKey=${encodeURIComponent(publicKey as string)}`
        );
        const data = await res.json();
        if (!cancelled && res.ok) {
          setPublishedAt(data.publishedAt ?? null);
        }
      } catch (e) {
        console.error('Failed to load published store', e);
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

  return { publishedAt, isPublishing, publish, error };
}
