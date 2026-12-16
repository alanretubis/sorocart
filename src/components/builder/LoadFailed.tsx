'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface Props {
  // What could not be loaded, as in "We couldn't load your stores."
  what: 'stores' | 'products';
  // Why, when the owner can act on it; otherwise that nothing was changed.
  message?: string | null;
  // Loads again; the page stops showing this once it worked.
  onRetry: () => void | Promise<void>;
  // The id of the element that takes keyboard focus once a retry worked: the page's main region by default.
  focusId?: string;
}

// An owner list that could not be loaded. Says so and offers a retry, rather than looking like an owner without
// stores or products.
export function LoadFailed({ what, message, onRetry, focusId = 'main' }: Props) {
  const [busy, setBusy] = useState(false);
  const [failedAgain, setFailedAgain] = useState(false);
  const running = useRef(false);
  const retried = useRef(false);

  // A retry that worked removes this, and the focused button with it: keyboard focus then goes to `focusId` instead of being lost.
  useEffect(() => () => {
    if (retried.current && (document.activeElement === document.body || document.activeElement === null)) {
      document.getElementById(focusId)?.focus({ preventScroll: true });
    }
  }, [focusId]);

  const retry = async () => {
    if (running.current) return;
    running.current = true;
    retried.current = true;
    // Cleared first, so the alert announces the same failure again.
    setFailedAgain(false);
    setBusy(true);
    try {
      await onRetry();
    } finally {
      running.current = false;
      setBusy(false);
      setFailedAgain(true);
    }
  };

  return (
    <Alert variant="destructive" className="mx-auto max-w-xl text-center">
      <p className="font-semibold">{`We couldn't load your ${what}.`}</p>
      <p className="mt-1">{message ?? 'Nothing has been changed.'}</p>
      {failedAgain && <p className="mt-1">{message ? "That didn't work." : "That didn't work. Check your connection and try again."}</p>}
      {/* aria-disabled while loading, not disabled, so the button keeps keyboard focus. */}
      <Button type="button" onClick={() => { void retry(); }} aria-disabled={busy || undefined} aria-busy={busy || undefined}
        className="mt-4 aria-disabled:cursor-default aria-disabled:opacity-50">
        {busy ? 'Trying again…' : 'Try again'}
      </Button>
    </Alert>
  );
}
