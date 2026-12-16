import { useState, useEffect } from 'react';
import { ownerFetch } from '@/lib/ownerFetch';

export interface UseNewsletterSubscriberCountResult {
  count: number;
  isLoading: boolean;
}

// Call this ONCE per page (src/app/page.tsx), mirroring useContactSubmissionCount's shape.
// storeId: the store to count (null: the wallet's first store).
export function useNewsletterSubscriberCount(publicKey: string | null, storeId: string | null = null): UseNewsletterSubscriberCountResult {
  const [count, setCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // This hook lives at page level and outlives wallet switches, so clear
    // the previous wallet's count whenever the key changes.
    setCount(0);
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    async function loadCount(key: string) {
      try {
        const store = storeId ? `&storeId=${encodeURIComponent(storeId)}` : '';
        const res = await ownerFetch(key, `/api/store/newsletter?publicKey=${encodeURIComponent(key)}${store}`);
        const data: unknown = await res.json();
        if (
          !cancelled &&
          res.ok &&
          typeof data === 'object' &&
          data !== null &&
          'count' in data &&
          typeof data.count === 'number'
        ) {
          setCount(data.count);
        }
      } catch (e) {
        console.error('Failed to load newsletter subscriber count', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadCount(publicKey);
    return () => {
      cancelled = true;
    };
  }, [publicKey, storeId]);

  return { count, isLoading };
}
