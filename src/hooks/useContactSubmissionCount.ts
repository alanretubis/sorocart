import { useState, useEffect } from 'react';
import { ownerFetch } from '@/lib/ownerFetch';

export interface UseContactSubmissionCountResult {
  count: number;
  isLoading: boolean;
}

// Call this ONCE per page (src/app/page.tsx), mirroring useProducts's shape.
// storeId: the store to count (null: the wallet's first store).
export function useContactSubmissionCount(publicKey: string | null, storeId: string | null = null): UseContactSubmissionCountResult {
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
        const res = await ownerFetch(key, `/api/store/contact?publicKey=${key}${store}`);
        if (!res.ok) {
          if (!cancelled && res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
          throw new Error('Could not load private store count');
        }
        const data = await res.json();
        if (!cancelled && typeof data.count === 'number') {
          setCount(data.count);
        }
      } catch (e) {
        console.error('Failed to load contact submission count', e);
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
