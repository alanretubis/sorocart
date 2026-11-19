'use client';

import { useCallback, useEffect, useState } from 'react';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';

const POLL_MS = 30_000;

// Whether any of this shopper's issues in the store has a store reply or proposal to look at. Checked on sign-in
// and every 30 seconds while the page is visible. A failed check hides the dot until the next one succeeds; signed out is always false.
export function useShopperIssueAlert(publicKey: string, signedIn: boolean): boolean {
  const [issueAlert, setIssueAlert] = useState(false);
  const check = useCallback(async () => {
    try {
      const res = await fetch(`/api/shopper/issues?store=${encodeURIComponent(publicKey)}`);
      const data: unknown = await res.json();
      if (res.ok) setIssueAlert(typeof data === 'object' && data !== null && (data as { alert?: unknown }).alert === true);
      else setIssueAlert(false);
    } catch {
      setIssueAlert(false);
    }
  }, [publicKey]);
  useEffect(() => {
    if (signedIn) void check();
    else setIssueAlert(false);
  }, [signedIn, check]);
  useVisiblePoll(() => { void check(); }, POLL_MS, signedIn);
  return signedIn && issueAlert;
}
