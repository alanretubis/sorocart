'use client';

import { useEffect, useRef, useState } from 'react';

import { useAuthStore } from '@/store/authStore';

// True once the stored wallet session has been read. The auth store skips
// hydration on the server, so the first render cannot know whether a visitor is
// connected: callers show neither the landing page nor the builder until then.
// It reads the session itself, once.
export function useAuthHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  // Kept across React's development double-run of effects, so the stored
  // session is read once per mount.
  const started = useRef(false);

  useEffect(() => {
    let active = true;
    const done = () => {
      if (active) setHydrated(true);
    };
    const unsubscribe = useAuthStore.persist.onFinishHydration(done);
    if (useAuthStore.persist.hasHydrated()) done();
    if (!started.current) {
      started.current = true;
      const pending: unknown = useAuthStore.persist.rehydrate();
      if (pending instanceof Promise) pending.then(done, done);
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return hydrated;
}
