import { useState, useEffect } from 'react';

export interface UseContactSubmissionCountResult {
  count: number;
  isLoading: boolean;
}

// Call this ONCE per page (src/app/page.tsx), mirroring useProducts's shape.
export function useContactSubmissionCount(publicKey: string | null): UseContactSubmissionCountResult {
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
    async function loadCount() {
      try {
        const res = await fetch(`/api/store/contact?publicKey=${publicKey}`);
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
    loadCount();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  return { count, isLoading };
}
