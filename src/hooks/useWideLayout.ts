import { useEffect, useState } from 'react';

const WIDE_QUERY = '(min-width: 1280px)';

// True from 1280px wide, where the builder shows three panes. False on the
// server, on the first client render (so hydration matches) and wherever
// matchMedia is unavailable.
export function useWideLayout(): boolean {
  const [wide, setWide] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(WIDE_QUERY);
    setWide(query.matches);
    const onChange = (event: MediaQueryListEvent) => setWide(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return wide;
}
