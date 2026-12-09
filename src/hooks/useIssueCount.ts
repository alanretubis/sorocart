'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';

export interface IssueCount {
  // Non-closed issues with something unread for the owner, and all non-closed issues.
  unread: number;
  open: number;
}

const ZERO: IssueCount = { unread: 0, open: 0 };
const POLL_MS = 30_000;

function isCount(data: unknown): data is IssueCount {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return typeof d.unread === 'number' && typeof d.open === 'number';
}

// The signed-in owner's issue counts for the builder toolbar: loaded on sign-in, then every 30 s while the page is
// visible (and on focus). Zeros without a wallet, after a 401, or until a check succeeds. Call this ONCE per page.
export function useIssueCount(publicKey: string | null): IssueCount {
  const [count, setCount] = useState<IssueCount>(ZERO);
  const activeKey = useRef(publicKey);
  activeKey.current = publicKey;
  // Responses are applied in request order, so a slow older poll never overwrites a newer one.
  const seq = useRef(0);
  const applied = useRef(0);

  const load = useCallback(async () => {
    if (!publicKey) return;
    const n = ++seq.current;
    try {
      const res = await fetch('/api/store/issues');
      if (activeKey.current !== publicKey || n <= applied.current) return;
      applied.current = n;
      if (res.status === 401) {
        setCount(ZERO);
        window.dispatchEvent(new Event('sorocart-session-expired'));
        return;
      }
      const data: unknown = await res.json().catch(() => null);
      if (activeKey.current !== publicKey) return;
      if (res.ok && isCount(data)) setCount({ unread: data.unread, open: data.open });
    } catch {
      // A failed check keeps the last count (zero until one succeeds), so the link does not flicker on a blip.
    }
  }, [publicKey]);

  useEffect(() => {
    // This hook outlives wallet switches, so the previous wallet's count goes at once.
    setCount(ZERO);
    void load();
  }, [load]);

  useVisiblePoll(() => { void load(); }, POLL_MS, publicKey !== null);

  return count;
}
