'use client';

import { useEffect, useRef } from 'react';

// Runs `fn` every `ms` while the page is visible, and when the window regains focus; nothing while hidden or disabled.
// The latest `fn` is always the one called, so passing a new function does not restart the timer.
export function useVisiblePoll(fn: () => void, ms: number, enabled: boolean): void {
  const latest = useRef(fn);
  useEffect(() => { latest.current = fn; }, [fn]);

  useEffect(() => {
    if (!enabled) return;
    const run = () => { if (document.visibilityState === 'visible') latest.current(); };
    const timer = window.setInterval(run, ms);
    window.addEventListener('focus', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', run);
    };
  }, [ms, enabled]);
}
