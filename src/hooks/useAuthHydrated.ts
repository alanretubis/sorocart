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
  const pendingRead = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let active = true;
    const done = () => {
      if (active) setHydrated(true);
    };
    // Zustand omits the persist API when storage is unavailable at creation.
    const persistence = useAuthStore.persist;
    if (!persistence) {
      done();
      return;
    }
    const unsubscribe = persistence.onFinishHydration(done);
    if (persistence.hasHydrated()) done();
    if (!started.current) {
      started.current = true;
      try {
        const pending = persistence.rehydrate();
        if (pending === undefined) done();
        else pendingRead.current = Promise.resolve(pending).then(() => undefined, () => undefined);
      } catch {
        // Blocked or corrupt storage must not leave the app on its loading shell.
        done();
      }
    }
    pendingRead.current?.then(done);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return hydrated;
}
